# Disclaimer

PiStage is an independent, community-developed open-source project and is not affiliated with, endorsed by, or sponsored by Raspberry Pi Ltd, SignalRGB, or any display manufacturer.

## Hardware & Display Configuration Risk

- PiStage issues live display-mode, power, and optional boot-configuration (`/boot/firmware/cmdline.txt`) commands to your Raspberry Pi 5 and connected HDMI displays.
- Applying unsupported custom resolutions, refresh rates, or timings outside your monitor's specifications may result in a blank screen or require manual recovery of `/boot/firmware/cmdline.txt`. Always verify custom modes with **Apply Mode Now** before persisting them for boot.
- Hardware monitoring readings (temperatures, fan RPM, voltages, GPU/CPU loads) are provided for informational purposes only and should not be relied upon as safety-critical thermal protection.

## No Warranty

This software is provided **"AS IS"**, without warranty of any kind, express or implied, as set forth in the [`LICENSE`](LICENSE) (MIT License). Use of this software and any changes made to your Raspberry Pi configuration are solely at your own risk.
