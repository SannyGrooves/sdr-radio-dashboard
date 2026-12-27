# Installers

One installer per system. Each one installs what is missing, puts the console in your own user folder, sets up the RTL-SDR dongle as far as
the system allows, and starts it. Run the same installer again to update: your stored stations are kept.

| System | Paste this line | Or from a downloaded copy of the repo |
|---|---|---|
| Windows 10 / 11 | in PowerShell:<br>`irm https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-windows.ps1 \| iex` | double-click `install-windows.bat` |
| macOS 10.15 or newer | in Terminal:<br>`bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-mac.command)"` | double-click `install-mac.command`, or `bash installers/install-mac.command` |
| Ubuntu (also Debian, Mint) | in a terminal:<br>`bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-ubuntu.sh)"` | `bash installers/install-ubuntu.sh` |
| NixOS | in a terminal:<br>`bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-nixos.sh)"` | `bash installers/install-nixos.sh` |

**Raspberry Pi as a radio server** (dongle in the Pi, operated from other devices): `install-raspberry-pi.sh`. It shows the same console
in the browser, and a command line; see [`server/README.md`](../server/README.md).

Run them as your normal user, without `sudo`; they ask for your password only when it is needed. Ubuntu without `curl`: `sudo apt install curl` first.

## What each one does

| | Windows | macOS | Ubuntu | NixOS |
|---|---|---|---|---|
| Web server | installs Python for your user if it is missing | nothing needed | installs python3 if it is missing | included |
| Browser with WebUSB | Edge is always there | offers Google Chrome if there is none | offers Google Chrome if there is none (Chromium on ARM) | adds Chromium if there is none |
| Dongle | opens **Zadig** if the WinUSB driver is missing; you click *Replace Driver* | nothing needed | udev rule and TV driver blacklist | the same, through the NixOS configuration |
| Console goes to | `%LOCALAPPDATA%\Programs\SDR-Console` | `~/Applications/SDR-Console` | `~/.local/share/sdr-console/app` | `/etc/nixos/sdr-console` and the Nix store |
| Stations and logs | `.run` in that folder | `.run` in that folder | `~/.local/share/sdr-console/data` | the same as Ubuntu |
| Start it with | shortcut on the desktop and in the Start menu | `sdr-console` | *SDR Console* in the applications menu | the same as Ubuntu |

On every system you also get the command `sdr-console` (`start`, `stop`, `status`, `open`, `log`, `doctor`, `autostart on`, `update`, `uninstall`;
all of them: `sdr-console help`). Open a new terminal window before you use it.

**The one step that can't be automatic** is the WinUSB driver on Windows: replacing a driver needs your click in Zadig. Plug the dongle in before you
run the installer, or run it again later.

**NixOS:** the installer adds `./sdr-console` to the `imports` in `/etc/nixos/configuration.nix`. It shows the change and asks first, keeps a backup in
`configuration.nix.before-sdr-console`, and puts everything back if `nixos-rebuild` fails. It works with and without flakes; choose
another configuration with `--flake REF`, and another folder with `SDR_NIXOS_DIR=/path`. Your own settings go in `/etc/nixos/sdr-console/default.nix`.

## Options

| | Windows | macOS | Ubuntu | NixOS |
|---|---|---|---|---|
| No questions | `-Yes` (skips Zadig) | `--yes` | `--yes` | `--yes` |
| Don't start the console | `-NoStart` | `--no-start` | `--no-start` | `--no-start` |
| Start it, but don't open the browser | `-NoBrowser` | `--no-browser` | `--no-browser` | `--no-browser` |
| Don't install a browser | | `--no-chrome` | `--no-chrome` | `--no-chromium` |
| Skip the dongle's driver | `-NoDriver` | | | |
| Remove the console | `-Uninstall` | `--uninstall` | `--uninstall` | `--uninstall` |

With a pasted line, put a word such as `sdr` before the options on macOS and Linux: `bash -c "$(curl ...)" sdr --no-start`. On Windows:
`& ([scriptblock]::Create((irm https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-windows.ps1))) -Uninstall`

Removing keeps your stations and logs unless you say otherwise. Python and browsers that an installer added stay too.

## Files

- `linux/sdr-console.sh` is the command `sdr-console` on Linux, `linux/70-sdr-console.rules` the USB permission; Ubuntu and NixOS share them.
- `nixos/module.nix` is the NixOS module, with the options `programs.sdr-console.enable` and `programs.sdr-console.browser`.
- `test/` holds the tests. GitHub Actions runs them on Windows, macOS and Ubuntu, also without Python or a browser. For NixOS it builds and
  runs the package and checks the module, but it does not start a whole NixOS system. No test uses a real dongle.
