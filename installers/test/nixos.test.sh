#!/bin/bash
# Test of install-nixos.sh and module.nix with only Nix, not a whole NixOS: bash installers/test/nixos.test.sh
# Changes some example configurations, builds the system parts that the module adds, and runs the command. Needs NIX_PATH with nixpkgs.
set -u
cd "$(dirname "$0")/../.." || exit 1
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export HOME="$T/home" SDR_NIXOS_DIR="$T/etc"; mkdir -p "$HOME" "$SDR_NIXOS_DIR"
unset XDG_DATA_HOME XDG_CONFIG_HOME
C="$SDR_NIXOS_DIR/configuration.nix"
fail() { echo "FAIL: $*"; exit 1; }
ok()   { echo "ok: $*"; }
inst() { bash installers/install-nixos.sh --yes --no-rebuild "$@"; }

base='boot.loader.grub.device = "nodev"; fileSystems."/" = { device = "none"; fsType = "tmpfs"; }; system.stateVersion = "25.11";'
echo '{ }' > "$T/etc/hardware-configuration.nix"
n=0
for imports in $'imports =\n    [ # Include the results of the hardware scan.\n      ./hardware-configuration.nix\n    ];' \
               'imports = [ ./hardware-configuration.nix ];' 'imports = [];' $'# imports = [ ./old.nix ];\n  imports = [\n    ./hardware-configuration.nix\n  ];'; do
  printf '{ config, pkgs, ... }:\n{\n  %s\n  %s\n}\n' "$imports" "$base" > "$C"
  cp "$C" "$T/before"
  inst >/dev/null || fail "install in: $imports"
  [ "$(nix-instantiate --eval -E "(import <nixpkgs/nixos> { configuration = $C; }).config.programs.sdr-console.enable")" = true ] || fail "not imported: $imports"
  cp "$C" "$T/once"; echo '# mine' >> "$T/etc/sdr-console/default.nix"
  inst >/dev/null && cmp "$C" "$T/once" || fail "a second run changed the configuration"
  grep -q '# mine' "$T/etc/sdr-console/default.nix" || fail "a second run changed the settings"
  n=$((n + 1))
  [ $n = 1 ] && cp -R "$T/etc" "$T/etc1"
  inst --uninstall >/dev/null || fail "uninstall"
  cmp "$C" "$T/before" || fail "uninstall did not restore: $imports"
  [ ! -e "$T/etc/sdr-console" ] || fail "uninstall left files"
done
ok "configuration.nix changed and restored"
printf '{ ... }:\n{\n  %s\n}\n' "$base" > "$C"; cp "$C" "$T/before"
inst > "$T/out" 2>&1 && fail "accepted a configuration without imports"
grep -q 'Add this line' "$T/out" && cmp "$C" "$T/before" && [ ! -e "$T/etc/sdr-console" ] || fail "no imports: wrong message or changed files"
ok "configuration without imports is left alone"

# a failed nixos-rebuild puts everything back, also in a git repository with a flake; sudo and nixos-rebuild are fakes
mkdir "$T/bin"; printf '#!/bin/sh\nexec "$@"\n' > "$T/bin/sudo"
printf '#!/bin/sh\ncd "$SDR_NIXOS_DIR" && git ls-files --error-unmatch sdr-console/module.nix sdr-console/src/v3/index.html && echo "rebuild $*"\nexit 1\n' > "$T/bin/nixos-rebuild"
chmod +x "$T/bin/"*
printf '{ ... }:\n{\n  imports = [ ./hardware-configuration.nix ];\n  %s\n}\n' "$base" > "$C"; cp "$C" "$T/before"
echo '{ }' > "$T/etc/flake.nix"; git -C "$T/etc" init -q && git -C "$T/etc" add -A || fail "git"
PATH="$T/bin:$PATH" bash installers/install-nixos.sh --yes --flake .#pc > "$T/out" 2>&1 && fail "a failed rebuild was accepted"
grep -q 'rebuild switch --flake .#pc' "$T/out" && grep -q 'configuration is as it was' "$T/out" || { cat "$T/out"; fail "failed rebuild"; }
cmp "$C" "$T/before" && [ ! -e "$T/etc/sdr-console" ] && [ -z "$(git -C "$T/etc" ls-files sdr-console)" ] || fail "a failed rebuild left changes"
ok "a failed rebuild is undone"

# the package and the udev rules as NixOS builds them (it also checks the rules)
sys="(import <nixpkgs/nixos> { configuration = $T/etc1/configuration.nix; })"
etc="$(nix-build --no-out-link -E "$sys.config.environment.etc.\"udev/rules.d\".source")" || fail "udev rules"
grep -q uaccess "$etc/70-sdr-console.rules" || fail "udev rule missing"
nix-instantiate --eval --strict -E "$sys.config.boot.blacklistedKernelModules" | grep -q dvb_usb_rtl28xxu || fail "blacklist"
pkg="$(nix-build --no-out-link -E "with $sys; builtins.head (builtins.filter (p: (p.name or \"\") == \"sdr-console\") config.environment.systemPackages)")" || fail "package"
nix-instantiate -E "$sys.config.system.build.toplevel" >/dev/null 2>&1 || fail "the whole system does not evaluate"
ok "module"

sdr="$pkg/bin/sdr-console"; P="${TEST_PORT:-8790}"
env -i HOME="$HOME" "$sdr" start --no-browser --port "$P" || fail "start"      # an empty PATH: the package must bring its own programs
hdr="$(curl -sI "http://127.0.0.1:$P/index.html")"
curl -s -o /dev/null -w '%{http_code}' -H 'If-Modified-Since: Thu, 01 Jan 1970 00:00:01 GMT' "http://127.0.0.1:$P/js/app.js" | grep -q 200 ||
  fail "after an update the browser would keep the old files"
echo "$hdr" | grep -qi x-sdr-console || fail "header"
curl -sf -X POST -H 'X-SDR-Stations: 1' -d '[]' "http://127.0.0.1:$P/stations" >/dev/null && [ -f "$HOME/.local/share/sdr-console/data/stations.json" ] || fail "stations"
env -i HOME="$HOME" "$sdr" stop || fail "stop"
ok "all done"
