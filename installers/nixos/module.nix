# NixOS module of the IC-R8600 SDR console. install-nixos.sh puts it in /etc/nixos/sdr-console, with the console in ./src.
# By hand: import this file from a copy of the repo and set programs.sdr-console.enable = true.
{ config, lib, pkgs, ... }:

let
  cfg = config.programs.sdr-console;
  src = if builtins.pathExists ./src then ./src else ../..;

  package = pkgs.runCommand "sdr-console" { nativeBuildInputs = [ pkgs.makeWrapper ]; } ''
    mkdir -p $out/share/sdr-console/installers $out/share/applications $out/lib/udev/rules.d
    cp -r ${src + "/v3"} $out/share/sdr-console/v3
    cp -r ${src + "/installers/linux"} $out/share/sdr-console/installers/linux
    cp ${src + "/installers/linux/70-sdr-console.rules"} $out/lib/udev/rules.d/70-sdr-console.rules
    makeWrapper ${pkgs.runtimeShell} $out/bin/sdr-console \
      --add-flags $out/share/sdr-console/installers/linux/sdr-console.sh \
      --set SDR_KIND nixos \
      --set SDR_COMMAND /run/current-system/sw/bin/sdr-console \
      --prefix PATH : ${lib.makeBinPath (with pkgs; [ bash coreutils curl gawk gnugrep gnused gnutar gzip python3 util-linux xdg-utils ])}
    cp ${desktopItem}/share/applications/* $out/share/applications/
  '';

  desktopItem = pkgs.makeDesktopItem {
    name = "sdr-console";
    desktopName = "SDR Console";
    comment = "IC-R8600 style console for RTL-SDR";
    exec = "sdr-console open";
    icon = "audio-card";
    categories = [ "AudioVideo" "Audio" "HamRadio" ];
  };
in
{
  options.programs.sdr-console = {
    enable = lib.mkEnableOption "the IC-R8600 SDR console, with USB access to RTL-SDR dongles";
    browser = lib.mkOption {
      type = lib.types.nullOr lib.types.package;
      default = null;
      example = lib.literalExpression "pkgs.chromium";
      description = "Browser with WebUSB to install along with the console; null if you already have Chrome, Chromium, Edge or Brave.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ package ] ++ lib.optional (cfg.browser != null) cfg.browser;
    # as a package and not extraRules: those run too late for uaccess
    services.udev.packages = [ package ];
    boot.blacklistedKernelModules = [ "dvb_usb_rtl28xxu" ];
  };
}
