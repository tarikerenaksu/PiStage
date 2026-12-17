"""Persistent JSON state store for PiDisplay scenes, display settings, rules, and media."""

from __future__ import annotations

import json
import threading
from copy import deepcopy
from pathlib import Path
from typing import Any, Dict, List, Optional

from .presets import DEFAULT_SCENES, get_initial_state


class StateStore:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir = self.data_dir / "media"
        self.media_dir.mkdir(parents=True, exist_ok=True)
        self.state_file = self.data_dir / "state.json"
        self._lock = threading.RLock()
        self._state: Dict[str, Any] = self._load()

    def _load(self) -> Dict[str, Any]:
        if self.state_file.exists():
            try:
                raw = json.loads(self.state_file.read_text(encoding="utf-8"))
                base = get_initial_state()
                # Merge defaults for newly added keys
                base["display"].update(raw.get("display", {}))
                for key, val in (raw.get("output") or {}).items():
                    if isinstance(val, dict) and isinstance(base["output"].get(key), dict):
                        base["output"][key].update(val)
                    else:
                        base["output"][key] = val
                if raw.get("scenes"):
                    base["scenes"] = raw["scenes"]
                if raw.get("active_scene_id"):
                    base["active_scene_id"] = raw["active_scene_id"]
                if "rules" in raw:
                    base["rules"] = raw["rules"]
                if "media_library" in raw:
                    base["media_library"] = raw["media_library"]
                return base
            except Exception:
                pass
        initial = get_initial_state()
        self._save_unlocked(initial)
        return initial

    def _save_unlocked(self, state: Dict[str, Any]) -> None:
        tmp = self.state_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.state_file)

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return deepcopy(self._state)

    def get_active_scene(self) -> Dict[str, Any]:
        with self._lock:
            active_id = self._state.get("active_scene_id")
            for scene in self._state["scenes"]:
                if scene["id"] == active_id:
                    return deepcopy(scene)
            return deepcopy(self._state["scenes"][0])

    def set_active_scene(self, scene_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            for scene in self._state["scenes"]:
                if scene["id"] == scene_id:
                    self._state["active_scene_id"] = scene_id
                    self._save_unlocked(self._state)
                    return deepcopy(scene)
            return None

    def upsert_scene(self, scene: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            scenes: List[Dict[str, Any]] = self._state["scenes"]
            for idx, existing in enumerate(scenes):
                if existing["id"] == scene["id"]:
                    scenes[idx] = deepcopy(scene)
                    self._save_unlocked(self._state)
                    return deepcopy(scene)
            scenes.append(deepcopy(scene))
            self._save_unlocked(self._state)
            return deepcopy(scene)

    def delete_scene(self, scene_id: str) -> bool:
        with self._lock:
            scenes = self._state["scenes"]
            if len(scenes) <= 1:
                return False
            new_scenes = [s for s in scenes if s["id"] != scene_id]
            if len(new_scenes) == len(scenes):
                return False
            self._state["scenes"] = new_scenes
            if self._state["active_scene_id"] == scene_id:
                self._state["active_scene_id"] = new_scenes[0]["id"]
            self._save_unlocked(self._state)
            return True

    def reset_presets(self) -> Dict[str, Any]:
        with self._lock:
            existing_ids = {s["id"] for s in self._state["scenes"]}
            for preset in DEFAULT_SCENES:
                if preset["id"] not in existing_ids:
                    self._state["scenes"].append(deepcopy(preset))
            self._save_unlocked(self._state)
            return deepcopy(self._state)

    def update_display(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            self._state["display"].update(patch)
            self._save_unlocked(self._state)
            return deepcopy(self._state["display"])

    def update_output(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            out = self._state["output"]
            for key, val in patch.items():
                if isinstance(val, dict) and isinstance(out.get(key), dict):
                    out[key].update(val)
                else:
                    out[key] = val
            self._save_unlocked(self._state)
            return deepcopy(out)

    def set_rules(self, rules: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        with self._lock:
            self._state["rules"] = deepcopy(rules)
            self._save_unlocked(self._state)
            return deepcopy(self._state["rules"])

    def add_media(self, item: Dict[str, Any]) -> List[Dict[str, Any]]:
        with self._lock:
            self._state["media_library"] = [
                m for m in self._state["media_library"] if m["id"] != item["id"]
            ]
            self._state["media_library"].insert(0, item)
            self._save_unlocked(self._state)
            return deepcopy(self._state["media_library"])

    def delete_media(self, media_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            removed = None
            kept = []
            for m in self._state["media_library"]:
                if m["id"] == media_id:
                    removed = m
                else:
                    kept.append(m)
            if removed:
                self._state["media_library"] = kept
                items = self._state["output"]["media"].get("items", [])
                self._state["output"]["media"]["items"] = [i for i in items if i != media_id]
                self._save_unlocked(self._state)
            return removed
