"""Optional password authentication and signed HttpOnly session cookies for PiStage."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

SESSION_COOKIE = "pistage_session"
PBKDF2_ITERATIONS = 200_000
MIN_PASSWORD_LEN = 4
MAX_FAILED_ATTEMPTS = 8
RATE_WINDOW_SEC = 60.0


class AuthManager:
    """Manages optional dashboard password protection using PBKDF2-HMAC-SHA256 and signed cookies."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.auth_file = data_dir / "auth.json"
        self._lock = threading.RLock()
        self._failures: Dict[str, List[float]] = {}
        self._cfg: Dict[str, Any] = self._load()

    def _load(self) -> Dict[str, Any]:
        default = {
            "enabled": False,
            "password_salt": "",
            "password_hash": "",
            "session_secret": secrets.token_hex(32),
            "session_days": 7,
        }
        if not self.auth_file.exists():
            return default
        try:
            raw = json.loads(self.auth_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                default.update(raw)
            if not default.get("session_secret"):
                default["session_secret"] = secrets.token_hex(32)
        except Exception:
            pass
        return default

    def _save(self) -> None:
        tmp = self.auth_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._cfg, indent=2), encoding="utf-8")
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
        tmp.replace(self.auth_file)
        try:
            os.chmod(self.auth_file, 0o600)
        except Exception:
            pass

    @staticmethod
    def _hash_password(password: str, salt_hex: str) -> str:
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt_hex),
            PBKDF2_ITERATIONS,
        )
        return dk.hex()

    @property
    def session_days(self) -> int:
        with self._lock:
            return max(1, int(self._cfg.get("session_days", 7)))

    def is_enabled(self) -> bool:
        with self._lock:
            return bool(self._cfg.get("enabled") and self._cfg.get("password_hash") and self._cfg.get("password_salt"))

    def public_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "enabled": self.is_enabled(),
                "session_days": self.session_days,
            }

    def verify_password(self, password: str) -> bool:
        with self._lock:
            if not self.is_enabled():
                return True
            if not isinstance(password, str) or not password:
                return False
            expected = str(self._cfg.get("password_hash", ""))
            salt = str(self._cfg.get("password_salt", ""))
            try:
                candidate = self._hash_password(password, salt)
            except Exception:
                return False
            return hmac.compare_digest(candidate, expected)

    def check_rate_limit(self, client_ip: str) -> int:
        now = time.time()
        with self._lock:
            recent = [t for t in self._failures.get(client_ip, []) if now - t < RATE_WINDOW_SEC]
            self._failures[client_ip] = recent
            if len(recent) >= MAX_FAILED_ATTEMPTS:
                oldest = min(recent)
                return max(1, int(RATE_WINDOW_SEC - (now - oldest)))
            return 0

    def record_failure(self, client_ip: str) -> None:
        now = time.time()
        with self._lock:
            recent = [t for t in self._failures.get(client_ip, []) if now - t < RATE_WINDOW_SEC]
            recent.append(now)
            self._failures[client_ip] = recent

    def clear_failures(self, client_ip: str) -> None:
        with self._lock:
            self._failures.pop(client_ip, None)

    def create_session_token(self) -> str:
        with self._lock:
            exp = int(time.time()) + self.session_days * 86400
            nonce = secrets.token_hex(12)
            pw_tag = str(self._cfg.get("password_hash", ""))[:16]
            payload = f"{exp}.{nonce}.{pw_tag}"
            sig = hmac.new(
                str(self._cfg["session_secret"]).encode("utf-8"),
                payload.encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            return f"{payload}.{sig}"

    def verify_session_token(self, token: Optional[str]) -> bool:
        with self._lock:
            if not self.is_enabled():
                return True
            if not token or not isinstance(token, str):
                return False
            parts = token.split(".")
            if len(parts) != 4:
                return False
            exp_s, nonce, pw_tag, sig = parts
            try:
                exp = int(exp_s)
            except ValueError:
                return False
            if exp < int(time.time()):
                return False
            expected_tag = str(self._cfg.get("password_hash", ""))[:16]
            if not hmac.compare_digest(pw_tag, expected_tag):
                return False
            payload = f"{exp_s}.{nonce}.{pw_tag}"
            expected_sig = hmac.new(
                str(self._cfg["session_secret"]).encode("utf-8"),
                payload.encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            return hmac.compare_digest(sig, expected_sig)

    def set_password(self, new_password: str, current_password: Optional[str] = None) -> None:
        if not isinstance(new_password, str) or len(new_password) < MIN_PASSWORD_LEN:
            raise ValueError(f"Password must be at least {MIN_PASSWORD_LEN} characters long.")
        with self._lock:
            if self.is_enabled():
                if not current_password or not self.verify_password(current_password):
                    raise PermissionError("Current password is incorrect.")
            salt = secrets.token_hex(16)
            pw_hash = self._hash_password(new_password, salt)
            self._cfg["enabled"] = True
            self._cfg["password_salt"] = salt
            self._cfg["password_hash"] = pw_hash
            self._cfg["session_secret"] = secrets.token_hex(32)
            self._save()

    def disable_password(self, current_password: str) -> None:
        with self._lock:
            if not self.is_enabled():
                return
            if not current_password or not self.verify_password(current_password):
                raise PermissionError("Current password is incorrect.")
            self._cfg["enabled"] = False
            self._cfg["password_salt"] = ""
            self._cfg["password_hash"] = ""
            self._cfg["session_secret"] = secrets.token_hex(32)
            self._save()
