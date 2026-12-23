self:
{ config, lib, pkgs, ... }:

let
  cfg = config.services.japanese-trainer;
  inherit (lib) mkEnableOption mkIf mkOption types;
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
  caBundle = "/etc/ssl/certs/ca-certificates.crt";

  # Both services see a root file system with only their own packages, their state directory and
  # the files below. Checked by nix/test.nix, which also runs everything they do inside it.
  sandbox = port: {
    confinement = {
      enable = true;
      binSh = null;
    };
    serviceConfig = {
      Restart = "on-failure";
      RestartSec = 5;

      # Who it runs as: a throwaway user without any privileges, also not inside its namespace.
      DynamicUser = true;
      PrivateUsers = true;
      CapabilityBoundingSet = "";
      AmbientCapabilities = "";
      NoNewPrivileges = true;
      RestrictSUIDSGID = true;
      KeyringMode = "private";
      UMask = "0077";
      StateDirectoryMode = "0700";

      # Files: name lookups and certificates from the host, nothing else.
      BindReadOnlyPaths = [
        "-/etc/resolv.conf"
        "-/etc/hosts"
        "-/etc/nsswitch.conf"
        "-/run/nscd"
        caBundle
      ];
      ProtectSystem = "strict";
      ProtectHome = true;
      PrivateTmp = true;
      PrivateMounts = true;
      # Only programs from the store can run, not files the service writes.
      NoExecPaths = "/";
      ExecPaths = "/nix/store";

      # Kernel and the rest of the machine.
      PrivateDevices = true;
      DevicePolicy = "closed";
      PrivateIPC = true;
      RemoveIPC = true;
      ProcSubset = "pid";
      ProtectProc = "invisible";
      ProtectClock = true;
      ProtectControlGroups = true;
      ProtectHostname = true;
      ProtectKernelLogs = true;
      ProtectKernelModules = true;
      ProtectKernelTunables = true;
      LockPersonality = true;
      RestrictNamespaces = true;
      RestrictRealtime = true;
      SystemCallArchitectures = "native";
      SystemCallFilter = [ "@system-service" "~@privileged @resources" ];
      SystemCallErrorNumber = "EPERM";

      # Network: may connect out (sync, AI) but listen on its own port only.
      # AF_UNIX is for name lookups through nscd.
      RestrictAddressFamilies = [ "AF_INET" "AF_INET6" "AF_UNIX" ];
      SocketBindDeny = "any";
      SocketBindAllow = "tcp:${toString port}";

      # A runaway process can't take the server down with it, or leave a dump of its secrets.
      MemoryMax = "1G";
      MemorySwapMax = 0;
      TasksMax = 128;
      LimitCORE = 0;
    };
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
      enable = mkEnableOption "the built-in headless Anki, which needs your own Anki sync server. When off, the trainer uses the AnkiConnect already running on this machine";
      package = mkOption {
        type = types.package;
        default = packages.anki-bridge;
        defaultText = "the flake's package";
        description = "Headless Anki package to run.";
      };
      username = mkOption {
        type = types.str;
        example = "me";
        description = "User name on your Anki sync server.";
      };
      passwordFile = mkOption {
        type = types.str;
        example = "/run/secrets/anki-sync";
        description = "File on the server holding the password. Not a Nix path, which would copy it to the store.";
      };
      syncUrl = mkOption {
        type = types.str;
        example = "http://127.0.0.1:27701/";
        description = "Your own Anki sync server, e.g. services.anki-sync-server. Not AnkiWeb: its terms allow only the official apps.";
      };
      syncMinutes = mkOption {
        type = types.ints.positive;
        default = 15;
        description = "Minutes between syncs. Opening the Today page syncs too.";
      };
      port = mkOption {
        type = types.port;
        default = 8765;
        description = "Local port of AnkiConnect, or of the built-in headless Anki.";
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
      {
        assertion = cfg.port >= 1024;
        message = "services.japanese-trainer.port must be 1024 or higher: the service has no privileges. Use a reverse proxy for 80 or 443.";
      }
    ];

    networking.firewall.allowedTCPPorts = mkIf cfg.openFirewall [ cfg.port ];

    systemd.services.japanese-trainer = lib.mkMerge [ (sandbox cfg.port) {
      description = "Japanese trainer";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        HOST = cfg.address;
        PORT = toString cfg.port;
        DATA_DIR = "%S/japanese-trainer";
        ANKI_URL = "http://127.0.0.1:${toString cfg.anki.port}";
        # Trust the host's certificates, so an AI server with a private CA works.
        NODE_OPTIONS = "--use-system-ca";
        SSL_CERT_FILE = caBundle;
      }
      // lib.optionalAttrs (cfg.ai.baseUrl != null) {
        AI_BASE_URL = cfg.ai.baseUrl;
        AI_MODEL = cfg.ai.model;
      }
      // lib.optionalAttrs (cfg.ai.apiKeyFile != null) { AI_API_KEY_FILE = "%d/ai-key"; };
      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        StateDirectory = "japanese-trainer";
        LoadCredential = lib.optional (cfg.ai.apiKeyFile != null) "ai-key:${cfg.ai.apiKeyFile}";
        # No MemoryDenyWriteExecute here: Node compiles JavaScript to machine code as it runs.
      };
    } ];

    systemd.services.japanese-trainer-anki = mkIf cfg.anki.enable (lib.mkMerge [ (sandbox cfg.anki.port) {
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
        ANKI_SYNC_URL = cfg.anki.syncUrl;
        SSL_CERT_FILE = caBundle;
      };
      serviceConfig = {
        ExecStart = lib.getExe' cfg.anki.package "anki-bridge";
        StateDirectory = "japanese-trainer-anki";
        LoadCredential = "password:${cfg.anki.passwordFile}";
        MemoryDenyWriteExecute = true;
      };
    } ]);
  };
}
