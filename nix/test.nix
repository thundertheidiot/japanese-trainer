# A whole setup in a VM: Anki's own sync server holding a collection, the headless Anki that
# downloads it, and the trainer in front. Sync and AI go over HTTPS with a private CA, as the sandbox
# must let through name lookups and the host's certificates. Run with `nix flake check -L`.
{ self, pkgs }:

let
  bridge = self.packages.${pkgs.stdenv.hostPlatform.system}.anki-bridge;
  seed = pkgs.writeText "seed.py" ''
    from anki.collection import Collection
    col = Collection("/tmp/mine.anki2")
    note = col.new_note(col.models.by_name("Basic"))
    note["Front"], note["Back"] = "学校", "school"
    col.add_note(note, col.decks.id("Kaishi"))
    auth = col.sync_login("me", "secret", "http://127.0.0.1:27701/")
    col.close_for_full_sync()
    col.full_upload_or_download(auth=auth, server_usn=None, upload=True)
  '';
  certs = pkgs.runCommand "test-certs" { nativeBuildInputs = [ pkgs.openssl ]; } ''
    mkdir $out && cd $out
    openssl req -x509 -newkey rsa:2048 -nodes -days 36500 -subj "/CN=Test CA" -keyout ca.key -out ca.pem
    openssl req -newkey rsa:2048 -nodes -subj "/CN=sync.test" -keyout key.pem -out csr.pem
    echo "subjectAltName=DNS:sync.test,DNS:ai.test" > ext
    openssl x509 -req -in csr.pem -CA ca.pem -CAkey ca.key -days 36500 -extfile ext -out cert.pem
  '';
  https = locations: {
    onlySSL = true;
    sslCertificate = "${certs}/cert.pem";
    sslCertificateKey = "${certs}/key.pem";
    inherit locations;
  };
  aiReply = builtins.toJSON {
    choices = [ { message.content = builtins.toJSON { sentences = [ { ja = "学校[がっこう]です。"; en = "It is a school."; words = [ 1 ]; } ]; }; } ];
  };
in
pkgs.testers.runNixOSTest {
  name = "japanese-trainer";
  nodes.machine = {
    imports = [ self.nixosModules.default ];
    services.anki-sync-server = {
      enable = true;
      address = "127.0.0.1";
      users = [ { username = "me"; password = "secret"; } ];
    };
    security.pki.certificateFiles = [ "${certs}/ca.pem" ];
    networking.hosts."127.0.0.1" = [ "sync.test" "ai.test" ];
    services.nginx = {
      enable = true;
      clientMaxBodySize = "100m";
      virtualHosts."sync.test" = https { "/".proxyPass = "http://127.0.0.1:27701"; };
      virtualHosts."ai.test" = https { "= /v1/chat/completions".alias = pkgs.writeText "reply.json" aiReply; };
      # Lets the static reply above answer POST requests.
      appendHttpConfig = "error_page 405 =200 $uri;";
    };
    environment.etc."anki-password".text = "secret";
    environment.etc."ai-key".text = "key";
    services.japanese-trainer = {
      enable = true;
      anki = {
        enable = true;
        username = "me";
        passwordFile = "/etc/anki-password";
        syncUrl = "https://sync.test/";
      };
      ai = {
        baseUrl = "https://ai.test/v1";
        model = "test";
        apiKeyFile = "/etc/ai-key";
      };
    };
    # Started by the test once the sync server has a collection.
    systemd.services.japanese-trainer-anki.wantedBy = pkgs.lib.mkForce [ ];
  };
  # With login and reviews on. Kanidm itself isn't here; this checks that nothing works without it.
  nodes.locked = {
    imports = [ self.nixosModules.default ];
    environment.etc."oidc-secret".text = "secret";
    environment.etc."api-token".text = "token";
    services.japanese-trainer = {
      enable = true;
      publicUrl = "https://trainer.test";
      reviewDeck = "Kaishi 1.5k";
      apiTokenFile = "/etc/api-token";
      oidc = {
        issuer = "https://idm.test/oauth2/openid/japanese-trainer";
        clientSecretFile = "/etc/oidc-secret";
      };
    };
  };
  testScript = ''
    import json

    def anki(action, **params):
        body = json.dumps({"action": action, "params": params})
        out = json.loads(machine.succeed(f"curl -sf localhost:8787/api/anki -d '{body}'"))
        assert out["error"] is None, out
        return out["result"]

    machine.wait_for_unit("anki-sync-server.service")
    machine.wait_for_open_port(27701)
    machine.succeed("PYTHONPATH=${pkgs.anki.lib}/${pkgs.anki.python.sitePackages} ${bridge.python}/bin/python ${seed}")

    machine.wait_for_unit("japanese-trainer.service")
    machine.wait_for_open_port(8787)
    machine.succeed("curl -sf localhost:8787/ | grep -q 'Japanese Practice'")

    machine.succeed("systemctl start japanese-trainer-anki")
    machine.wait_for_open_port(8765)
    machine.wait_until_succeeds("curl -sf localhost:8765 -d '{\"action\": \"deckNames\"}' | grep -q Kaishi", timeout=60)
    notes = anki("notesInfo", notes=anki("findNotes", query="deck:Kaishi"))
    assert notes[0]["fields"]["Front"]["value"] == "学校", notes

    # The learner profile survives a restart.
    machine.succeed("curl -sf localhost:8787/api/notes -d '{\"author\": \"test\", \"text\": \"mixes up シ and ツ\"}'")
    machine.succeed("systemctl restart japanese-trainer")
    machine.wait_for_open_port(8787)
    machine.succeed("curl -sf localhost:8787/api/profile | grep -q 'mixes up'")

    # The AI is reachable from inside the sandbox.
    words = json.dumps({"words": [{"id": "a", "text": "学校", "reading": "がっこう", "meaning": "school"}], "count": 1, "direction": "ja-en"})
    out = machine.succeed(f"curl -s localhost:8787/api/ai/sentences -d '{words}'")
    assert "It is a school." in out, out

    locked.wait_for_unit("japanese-trainer.service")
    locked.wait_for_open_port(8787)
    locked.succeed("curl -sf localhost:8787/ | grep -q 'Japanese Practice'")
    for path in ["profile", "review"]:
        code = locked.succeed(f"curl -s -o /dev/null -w '%{{http_code}}' localhost:8787/api/{path}")
        assert code == "401", code
    locked.succeed("curl -sf -H 'Authorization: Bearer token' localhost:8787/api/profile")
    ping = '{"jsonrpc": "2.0", "id": 1, "method": "ping"}'
    locked.succeed(f"curl -sf -H 'Authorization: Bearer token' localhost:8787/mcp -d '{ping}'")
    locked.fail(f"curl -sf localhost:8787/mcp -d '{ping}'")
    locked.succeed("curl -si localhost:8787/auth/login | grep -qi 'location: /?login-error='")

    for unit in ["japanese-trainer", "japanese-trainer-anki"]:
        pid = machine.succeed(f"systemctl show -P MainPID {unit}").strip()
        status = machine.succeed(f"cat /proc/{pid}/status")
        assert "CapBnd:\t0000000000000000" in status and "NoNewPrivs:\t1" in status and "Seccomp:\t2" in status, status
        # Its root holds nothing of the host's beyond what the module binds.
        for path in ["etc/passwd", "etc/anki-password", "etc/shadow", "bin/sh", "run/current-system", "var/lib/private/anki-sync-server"]:
            machine.fail(f"test -e /proc/{pid}/root/{path}")
        print(machine.succeed(f"ls -A /proc/{pid}/root /proc/{pid}/root/etc"))
        # 0 is locked down, 10 is wide open.
        print(machine.succeed(f"systemd-analyze security --no-pager {unit}"))
        machine.succeed(f"systemd-analyze security --no-pager --threshold=15 {unit}")
    machine.fail("journalctl -b -u japanese-trainer -u japanese-trainer-anki | grep -iE 'sync failed|not permitted|denied'")
  '';
}
