self:
{ config, lib, pkgs, ... }:

let
  cfg = config.services.japanese-trainer;
  inherit (lib) mkEnableOption mkIf mkOption types;
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
  caBundle = "/etc/ssl/certs/ca-certificates.crt";
  etc = config.environment.etc;
  nscd = config.services.nscd.enable;

  # systemd gives % a meaning of its own, and drops a variable it can't make sense of.
  escape = lib.replaceStrings [ "%" ] [ "%%" ];

  secretFiles = lib.filterAttrs (_: file: file != null) {
    "oidc.clientSecretFile" = cfg.oidc.clientSecretFile;
    apiTokenFile = cfg.apiTokenFile;
    "ai.apiKeyFile" = cfg.ai.apiKeyFile;
    "albedo.tokenFile" = cfg.albedo.tokenFile;
  };

  # The services see a root file system with only their own packages, their state directory, the
  # files below, and /proc, /sys and /dev cut down by systemd. nix/test.nix checks this.
  sandbox = port: {
    confinement = {
      enable = true;
      binSh = null;
    };
    # Files are bound when a service starts, so it has to restart to see new ones.
    restartTriggers = map (name: etc.${name}.source) (
      lib.filter (name: etc ? ${name}) [ "hosts" "nsswitch.conf" "ssl/certs/ca-certificates.crt" ]
    );
    after = lib.optional nscd "nscd.service";
    partOf = lib.optional nscd "nscd.service";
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

      # Files: name lookups and certificates from the host, nothing else. Lookups go through the host's
      # nscd, which notices when resolv.conf changes; the copy bound here does not.
      BindReadOnlyPaths = [
        "-/etc/resolv.conf"
        "-/etc/hosts"
        "-/etc/nsswitch.conf"
        caBundle
      ]
      ++ lib.optional nscd "/run/nscd:/var/run/nscd";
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

      # Network: may listen on its own port only, and connect out to allowedNetworks.
      # AF_UNIX is for name lookups through nscd.
      RestrictAddressFamilies = [ "AF_INET" "AF_INET6" "AF_UNIX" ];
      SocketBindDeny = "any";
      SocketBindAllow = "tcp:${toString port}";

      # A runaway process can't take the server down with it, or leave a dump of its secrets.
      MemoryMax = "1G";
      MemorySwapMax = 0;
      TasksMax = 128;
      LimitCORE = 0;
    }
    // lib.optionalAttrs (cfg.allowedNetworks != null) {
      IPAddressDeny = "any";
      IPAddressAllow = [ "localhost" ] ++ cfg.allowedNetworks;
    };
  };
in
{
  imports = map (name: lib.mkRemovedOptionModule ([ "services" "japanese-trainer" ] ++ name) "The trainer keeps the cards itself now. See docs/guide.md for moving yours from Anki.") [
    [ "reviewDeck" ]
    [ "anki" ]
  ];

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
      description = "Address to listen on. Keep the default behind a reverse proxy; this is plain http.";
    };
    port = mkOption {
      type = types.port;
      default = 8787;
      description = "Port to listen on.";
    };
    openFirewall = mkEnableOption "opening the port in the firewall";
    allowedNetworks = mkOption {
      type = types.nullOr (types.listOf types.str);
      default = null;
      example = [ "10.0.0.0/24" ];
      description = ''
        Addresses the services may talk to, in either direction, besides this machine itself; null
        for any. Must cover the login server, the AI, and the reverse proxy if they run elsewhere,
        and the DNS server if services.nscd is off. An empty list allows only this machine.
      '';
    };
    publicUrl = mkOption {
      type = types.nullOr (types.either types.str (types.nonEmptyListOf types.str));
      default = null;
      example = "https://japanese.example.com";
      description = "Address people open the trainer at through your reverse proxy, or a list of several. Needed for login; the login server has to know /auth/callback at each.";
    };

    oidc = {
      issuer = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "https://idm.example.com/oauth2/openid/japanese-trainer";
        description = "OpenID Connect issuer to log in with, e.g. Kanidm; null turns login off.";
      };
      clientId = mkOption {
        type = types.str;
        default = "japanese-trainer";
        description = "Client name at the login server.";
      };
      clientSecretFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/trainer-oidc";
        description = "File on the server holding the client secret.";
      };
      owner = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "me@idm.example.com";
        description = "Your username as the login server sends it (Kanidm: name@domain, unless told to prefer short names). Whoever logs in with it first gets the owner's account: the progress from before there were accounts, and the AI. Everyone else who may log in gets an account of their own.";
      };
    };

    apiTokenFile = mkOption {
      type = types.nullOr types.str;
      default = null;
      example = "/run/secrets/trainer-token";
      description = "File holding a token for AI agents: with it they can read the owner's data over MCP (/mcp) and leave notes.";
    };

    ankiSyncUrl = mkOption {
      type = types.nullOr types.str;
      default = null;
      example = "https://sync.example.com";
      description = "Sync server for Anki to suggest under Cards, such as one from services.anki-sync-server, so people only need their username and password. They can also name another one. Only this one, and any the owner names, may be inside the network.";
    };

    voicevox = {
      enable = mkEnableOption "reading aloud with VOICEVOX, instead of each browser's own voice. Its runtime (voicevox-onnxruntime) is unfree, so allow that in nixpkgs.config";
      package = mkOption {
        type = types.package;
        default = pkgs.voicevox-engine;
        defaultText = lib.literalExpression "pkgs.voicevox-engine";
        description = "VOICEVOX engine to run.";
      };
      port = mkOption {
        type = types.port;
        default = 50021;
        description = "Local port of the engine.";
      };
      threads = mkOption {
        type = types.ints.positive;
        default = 2;
        description = "Processor cores it may use at once.";
      };
      memoryMax = mkOption {
        type = types.str;
        default = "2G";
        description = "Memory limit. Every voice that is used stays loaded, at about 70 MB each; past the limit the engine restarts.";
      };
    };

    ai = {
      baseUrl = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "http://127.0.0.1:4318/v1";
        description = "AI for the Sentences and Story tabs: albedo's proxy, or another API with /responses that keeps conversations; null turns it off.";
      };
      model = mkOption {
        type = types.nullOr types.str;
        default = null;
        description = "Model to use, named as that API names it. Settings in the trainer can pick another one per task.";
      };
      apiKeyFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/openrouter";
        description = "File on the server holding the API key, if the API needs one.";
      };
    };

    albedo = {
      url = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "http://127.0.0.1:4320";
        description = "albedo's daemon, to ask a tutor about the story; null turns it off. The daemon needs a fixed ALBEDO_PORT and ALBEDO_TOKEN.";
      };
      tokenFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/albedo-token";
        description = "File on the server holding the daemon's token. Whoever has it can run commands as the user albedo runs as.";
      };
      workspace = mkOption {
        type = types.str;
        default = "/var/empty";
        description = "Directory the tutor's sessions run in. It must exist where albedo runs, and is best empty, so they don't pick up a project's instructions.";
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
        assertion = (cfg.albedo.url == null) == (cfg.albedo.tokenFile == null);
        message = "services.japanese-trainer.albedo needs both url and tokenFile.";
      }
      {
        assertion = cfg.albedo.url == null || (cfg.oidc.issuer != null && cfg.ai.baseUrl != null);
        message = "services.japanese-trainer.albedo needs login (oidc), as its sessions can run commands, and ai, for the models.";
      }
      {
        assertion = cfg.oidc.issuer == null || (
          cfg.oidc.clientSecretFile != null
          && cfg.oidc.owner != null
          && cfg.publicUrl != null
          && lib.all (lib.hasPrefix "https://") (lib.toList cfg.publicUrl)
          && lib.hasPrefix "https://" cfg.oidc.issuer
        );
        message = "services.japanese-trainer.oidc needs clientSecretFile, owner, and https:// addresses in issuer and publicUrl.";
      }
      {
        assertion = lib.all (file: lib.hasPrefix "/" file && !lib.hasPrefix builtins.storeDir file) (lib.attrValues secretFiles);
        message = "services.japanese-trainer: ${lib.concatStringsSep ", " (lib.attrNames secretFiles)} must be absolute paths outside the Nix store, which everyone can read.";
      }
      {
        assertion = !cfg.voicevox.enable || (cfg.voicevox.port >= 1024 && cfg.voicevox.port != cfg.port);
        message = "services.japanese-trainer.voicevox.port must be 1024 or higher, and differ from the trainer's port.";
      }
      {
        assertion = cfg.port >= 1024;
        message = "services.japanese-trainer.port must be 1024 or higher: the service has no privileges. Use a reverse proxy for 80 or 443.";
      }
    ];

    warnings = lib.optional (cfg.oidc.issuer != null && cfg.openFirewall)
      "services.japanese-trainer: login only works through publicUrl; openFirewall also exposes the plain http port behind it.";

    networking.firewall.allowedTCPPorts = mkIf cfg.openFirewall [ cfg.port ];

    systemd.services.japanese-trainer = lib.mkMerge [ (sandbox cfg.port) {
      description = "Japanese trainer";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      # Where the state really is with DynamicUser. If that is a mount of its own, systemd doesn't wait
      # for it by itself, and the trainer would start without anyone's progress.
      unitConfig.RequiresMountsFor = "/var/lib/private/japanese-trainer";
      environment = {
        HOST = escape cfg.address;
        PORT = toString cfg.port;
        DATA_DIR = "%S/japanese-trainer";
        # Trust the host's certificates, so an AI server with a private CA works.
        NODE_OPTIONS = "--use-system-ca";
        SSL_CERT_FILE = caBundle;
      }
      // lib.optionalAttrs (cfg.ai.baseUrl != null) {
        AI_BASE_URL = escape cfg.ai.baseUrl;
        AI_MODEL = escape cfg.ai.model;
      }
      // lib.optionalAttrs (cfg.ai.apiKeyFile != null) { AI_API_KEY_FILE = "%d/ai-key"; }
      // lib.optionalAttrs (cfg.albedo.url != null) {
        ALBEDO_URL = escape cfg.albedo.url;
        ALBEDO_TOKEN_FILE = "%d/albedo-token";
        ALBEDO_WORKSPACE = escape cfg.albedo.workspace;
      }
      // lib.optionalAttrs cfg.voicevox.enable { VOICE_URL = "http://127.0.0.1:${toString cfg.voicevox.port}"; }
      // lib.optionalAttrs (cfg.ankiSyncUrl != null) { ANKI_SYNC_URL = escape cfg.ankiSyncUrl; }
      # The sandbox hides /etc/localtime, and study days depend on local time.
      // lib.optionalAttrs (config.time.timeZone != null) { TZ = config.time.timeZone; }
      // lib.optionalAttrs (cfg.publicUrl != null) { PUBLIC_URL = escape (toString cfg.publicUrl); }
      // lib.optionalAttrs (cfg.oidc.issuer != null) {
        OIDC_ISSUER = escape cfg.oidc.issuer;
        OIDC_CLIENT_ID = escape cfg.oidc.clientId;
        OIDC_CLIENT_SECRET_FILE = "%d/oidc-secret";
        OWNER = escape cfg.oidc.owner;
      }
      // lib.optionalAttrs (cfg.apiTokenFile != null) { API_TOKEN_FILE = "%d/api-token"; };
      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        StateDirectory = "japanese-trainer";
        LoadCredential =
          lib.optional (cfg.ai.apiKeyFile != null) "ai-key:${escape cfg.ai.apiKeyFile}"
          ++ lib.optional (cfg.albedo.url != null) "albedo-token:${escape cfg.albedo.tokenFile}"
          ++ lib.optional (cfg.oidc.issuer != null) "oidc-secret:${escape cfg.oidc.clientSecretFile}"
          ++ lib.optional (cfg.apiTokenFile != null) "api-token:${escape cfg.apiTokenFile}";
        # No MemoryDenyWriteExecute here: Node compiles JavaScript to machine code as it runs.
      };
    } ];

    systemd.services.japanese-trainer-voicevox = mkIf cfg.voicevox.enable (lib.mkMerge [ (sandbox cfg.voicevox.port) {
      description = "VOICEVOX for the Japanese trainer";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      # It keeps its settings in the home directory.
      environment.HOME = "%S/japanese-trainer-voicevox";
      serviceConfig = {
        ExecStart = lib.concatStringsSep " " [
          (lib.getExe cfg.voicevox.package)
          "--host 127.0.0.1"
          "--port ${toString cfg.voicevox.port}"
          "--cpu_num_threads ${toString cfg.voicevox.threads}"
          "--disable_mutable_api"
        ];
        StateDirectory = "japanese-trainer-voicevox";
        MemoryMax = lib.mkForce cfg.voicevox.memoryMax;
        RestartSec = lib.mkForce 1;
        # Speech can wait for whatever else the machine does.
        Nice = 10;
        CPUWeight = 20;
        # It has no business on the network at all.
        IPAddressDeny = lib.mkForce "any";
        IPAddressAllow = lib.mkForce [ "localhost" ];
      };
    } ]);
  };
}
