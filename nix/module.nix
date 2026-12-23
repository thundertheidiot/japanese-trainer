self:
{ config, lib, pkgs, ... }:

let
  cfg = config.services.japanese-trainer;
  inherit (lib) mkEnableOption mkIf mkOption types;
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
  hardening = {
    DynamicUser = true;
    Restart = "on-failure";
    RestartSec = 5;
    ProtectSystem = "strict";
    ProtectHome = true;
    PrivateDevices = true;
    ProtectKernelTunables = true;
    ProtectKernelModules = true;
    ProtectControlGroups = true;
    RestrictAddressFamilies = [ "AF_INET" "AF_INET6" "AF_UNIX" ];
    UMask = "0077";
  };
in
{
  options.services.japanese-trainer = {
    enable = mkEnableOption "the Japanese trainer";
    package = mkOption {
      type = types.package;
      default = packages.default;
      defaultText = "the flake's package";
      description = "Trainer package to run.";
    };
    address = mkOption {
      type = types.str;
      default = "127.0.0.1";
      description = "Address to listen on. There is no login, so keep it on a trusted network or behind a proxy that has one.";
    };
    port = mkOption {
      type = types.port;
      default = 8787;
      description = "Port to listen on.";
    };
    openFirewall = mkEnableOption "opening the port in the firewall";

    anki = {
      enable = mkEnableOption "the headless Anki that syncs your collection" // { default = true; };
      package = mkOption {
        type = types.package;
        default = packages.anki-bridge;
        defaultText = "the flake's package";
        description = "Headless Anki package to run.";
      };
      username = mkOption {
        type = types.str;
        example = "me@example.com";
        description = "AnkiWeb (or sync server) user name.";
      };
      passwordFile = mkOption {
        type = types.str;
        example = "/run/secrets/ankiweb";
        description = "File on the server holding the password. Not a Nix path, which would copy it to the store.";
      };
      syncUrl = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "http://127.0.0.1:27701/";
        description = "Your own Anki sync server; null for AnkiWeb.";
      };
      syncMinutes = mkOption {
        type = types.ints.positive;
        default = 15;
        description = "Minutes between syncs. Opening the Today page syncs too.";
      };
      port = mkOption {
        type = types.port;
        default = 8765;
        description = "Local port of the headless Anki; never opened to the network.";
      };
    };

    ai = {
      baseUrl = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "https://openrouter.ai/api/v1";
        description = "OpenAI-compatible API for the Sentences tab; null turns it off.";
      };
      model = mkOption {
        type = types.nullOr types.str;
        default = null;
        description = "Model name at that API.";
      };
      apiKeyFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/openrouter";
        description = "File on the server holding the API key, if the API needs one.";
      };
    };
  };

  config = mkIf cfg.enable {
    assertions = [
      {
        assertion = (cfg.ai.baseUrl == null) == (cfg.ai.model == null);
        message = "services.japanese-trainer.ai needs both baseUrl and model.";
      }
    ];

    networking.firewall.allowedTCPPorts = mkIf cfg.openFirewall [ cfg.port ];

    systemd.services.japanese-trainer = {
      description = "Japanese trainer";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        HOST = cfg.address;
        PORT = toString cfg.port;
        DATA_DIR = "%S/japanese-trainer";
        ANKI_URL = "http://127.0.0.1:${toString cfg.anki.port}";
      }
      // lib.optionalAttrs (cfg.ai.baseUrl != null) {
        AI_BASE_URL = cfg.ai.baseUrl;
        AI_MODEL = cfg.ai.model;
      }
      // lib.optionalAttrs (cfg.ai.apiKeyFile != null) { AI_API_KEY_FILE = "%d/ai-key"; };
      serviceConfig = hardening // {
        ExecStart = lib.getExe cfg.package;
        StateDirectory = "japanese-trainer";
        LoadCredential = lib.optional (cfg.ai.apiKeyFile != null) "ai-key:${cfg.ai.apiKeyFile}";
      };
    };

    systemd.services.japanese-trainer-anki = mkIf cfg.anki.enable {
      description = "Headless Anki for the Japanese trainer";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];
      environment = {
        ANKI_DATA_DIR = "%S/japanese-trainer-anki";
        ANKI_USERNAME = cfg.anki.username;
        ANKI_PASSWORD_FILE = "%d/password";
        ANKI_SYNC_MINUTES = toString cfg.anki.syncMinutes;
        ANKI_BRIDGE_PORT = toString cfg.anki.port;
      }
      // lib.optionalAttrs (cfg.anki.syncUrl != null) { ANKI_SYNC_URL = cfg.anki.syncUrl; };
      serviceConfig = hardening // {
        ExecStart = lib.getExe' cfg.anki.package "anki-bridge";
        StateDirectory = "japanese-trainer-anki";
        LoadCredential = "password:${cfg.anki.passwordFile}";
      };
    };
  };
}
