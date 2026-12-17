# Contributing to PiStage

Thank you for your interest in contributing to **PiStage**! Bug reports, display-mode additions, hardware compatibility reports, and pull requests are all welcome.

---

## Ways to Contribute

- **Report bugs:** Use the [Bug Report](.github/ISSUE_TEMPLATE/bug_report.md) template and include your Raspberry Pi model, OS version (Bookworm/Trixie), display server (`labwc` Wayland or X11), and connected HDMI monitor details.
- **Suggest features or display panels:** Use the [Feature Request](.github/ISSUE_TEMPLATE/feature_request.md) template to propose new widgets, shaders, app presets, or global display modes.
- **Submit pull requests:** Follow the development workflow below.

---

## Development Setup

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# Linux / macOS:      source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn pidisplay.server:app --reload --host 0.0.0.0 --port 5050
```

Open `http://127.0.0.1:5050/studio` and `http://127.0.0.1:5050/display` to test changes locally in simulation mode, or deploy to a Raspberry Pi 5 using `deploy_to_pi.py`.

---

## Pull Request Guidelines

- Keep changes focused and modular; avoid mixing unrelated refactors into a single PR.
- Keep shell scripts (`pi/*.sh`) formatted with Unix LF (`\n`) line endings and compatible with Debian's default `mawk` / `bash`.
- Never commit runtime files (`data/`), local passwords, SSH keys, or personal IP addresses.
- Update `README.md`, `docs/INSTALL.md`, or `docs/API.md` whenever you add or change user-facing options, CLI flags, or API endpoints.
- Test on both Wayland (`labwc`) and local simulation mode when changing `hdmi_control.py`, `output_manager.py`, or `window_control.py`.

---

## Code of Conduct

All contributors are expected to follow the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
