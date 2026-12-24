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
    echo "subjectAltName=DNS:sync.test,DNS:ai.test,DNS:idm.test" > ext
    openssl x509 -req -in csr.pem -CA ca.pem -CAkey ca.key -days 36500 -extfile ext -out cert.pem
  '';
  https = locations: {
    onlySSL = true;
    sslCertificate = "${certs}/cert.pem";
    sslCertificateKey = "${certs}/key.pem";
    inherit locations;
  };
  # Just enough of a login server to be sent there. The %20 would be lost if the module didn't escape it.
  issuer = "https://idm.test/oauth2/openid/japanese%20trainer";
  idm = pkgs.writeTextDir "oauth2/openid/japanese trainer/.well-known/openid-configuration" (builtins.toJSON {
    inherit issuer;
    authorization_endpoint = "https://idm.test/authorize";
    token_endpoint = "https://idm.test/token";
    jwks_uri = "https://idm.test/jwks";
  });
  aiReply = builtins.toJSON {
    id = "reply";
    output = [ { type = "message"; content = [ { type = "output_text"; text = builtins.toJSON {
      sentences = [ { ja = "学校[がっこう]です。"; en = "It is a school."; words = [ 1 ]; } ];
      title = "At school";
      lines = [ { speaker = ""; ja = "学校[がっこう]です。"; en = "It is a school."; } ];
    }; } ]; } ];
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
      virtualHosts."ai.test" = https { "= /v1/responses".alias = pkgs.writeText "reply.json" aiReply; };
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
  # With login and reviews on, and allowed to talk to nothing but itself. There is no Kanidm here, so
  # this covers getting to the login, and that nothing works without one.
  nodes.locked = {
    imports = [ self.nixosModules.default ];
    security.pki.certificateFiles = [ "${certs}/ca.pem" ];
    services.nginx = {
      enable = true;
      virtualHosts."idm.test" = https { "/".root = idm; };
    };
    environment.etc."oidc-secret".text = "secret";
    environment.etc."api-token".text = "token";
    environment.etc."albedo-token".text = "daemon";
    environment.etc."empty".text = "\n";
    time.timeZone = "Asia/Tokyo";
    services.japanese-trainer = {
      enable = true;
      publicUrl = "https://trainer.test";
      reviewDeck = "Kaishi 100%";
      apiTokenFile = "/etc/api-token";
      allowedNetworks = [ ];
      ai = {
        baseUrl = "http://127.0.0.1:4318/v1";
        model = "test/test";
      };
      albedo = {
        url = "http://127.0.0.1:4320";
        tokenFile = "/etc/albedo-token";
      };
      oidc = {
        inherit issuer;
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

    # The tokenizer that checks stories fits in the sandbox and its memory limit.
    story = json.loads(machine.succeed(f"curl -sf localhost:8787/api/story -d '{words}'"))
    machine.wait_until_succeeds("curl -sf localhost:8787/api/story | grep -q '\"writing\":false'", timeout=120)
    out = machine.succeed(f"curl -s 'localhost:8787/api/story/episode?day={story['today']}'")
    assert json.loads(out)["lines"][0]["pieces"][0]["kind"] == "known", out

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
    config = json.loads(locked.succeed("curl -sf localhost:8787/api/config"))
    assert config["reviewDeck"] == "Kaishi 100%" and config["login"] == {"user": None} and config["tutor"], config
    # The token for agents doesn't open the tutor.
    for request in ["'localhost:8787/api/story/chat?day=2026-01-01'", "localhost:8787/api/story/chat -d '{}'"]:
        code = locked.succeed(f"curl -s -o /dev/null -w '%{{http_code}}' -H 'Authorization: Bearer token' {request}")
        assert code == "401", code

    # The name of the login server only becomes known now, as when DNS comes up after the trainer.
    login = "curl -si localhost:8787/auth/login | tr -d '\\r' | grep -i '^location: "
    locked.succeed(login + "/?login-error='")
    locked.succeed("cat /etc/hosts > /root/hosts && echo '127.0.0.1 idm.test' >> /root/hosts && mv /root/hosts /etc/hosts")
    locked.succeed(login + "https://idm.test/authorize?'")
    # nscd gets a new socket when it restarts.
    locked.succeed("systemctl restart nscd")
    locked.wait_for_open_port(8787)
    locked.succeed(login + "https://idm.test/authorize?'")

    def sandboxed(node, unit):
        pid = node.succeed(f"systemctl show -P MainPID {unit}").strip()
        status = node.succeed(f"cat /proc/{pid}/status")
        assert "CapBnd:\t0000000000000000" in status and "NoNewPrivs:\t1" in status and "Seccomp:\t2" in status, status
        # Its root holds nothing of the host's beyond what the module binds.
        etc = set(node.succeed(f"find /proc/{pid}/root/etc -mindepth 1 -maxdepth 1 -printf '%f\\n'").split())
        assert etc <= {"hosts", "nsswitch.conf", "resolv.conf", "ssl"}, etc
        for path in ["bin/sh", "run/current-system", "var/lib/private/anki-sync-server", "home"]:
            node.fail(f"test -e /proc/{pid}/root/{path}")
        # 0 is locked down, 10 is wide open.
        print(node.succeed(f"systemd-analyze security --no-pager {unit} | tail -n 1"))
        node.succeed(f"systemd-analyze security --no-pager --threshold=11 {unit}")

    sandboxed(machine, "japanese-trainer")
    sandboxed(machine, "japanese-trainer-anki")
    sandboxed(locked, "japanese-trainer")
    locked.succeed("systemctl show -P IPAddressDeny japanese-trainer | grep -q '0.0.0.0/0'")

    # With an unusable secret it doesn't start, rather than start without protection.
    locked.succeed("mkdir -p /run/systemd/system/japanese-trainer.service.d")
    locked.succeed("printf '[Service]\\nRestart=no\\nLoadCredential=\\nLoadCredential=oidc-secret:/etc/oidc-secret\\nLoadCredential=albedo-token:/etc/albedo-token\\nLoadCredential=api-token:/etc/empty\\n' > /run/systemd/system/japanese-trainer.service.d/test.conf")
    locked.succeed("systemctl daemon-reload")
    locked.execute("systemctl restart japanese-trainer")
    locked.wait_until_succeeds("systemctl is-failed japanese-trainer")
    locked.succeed("journalctl -b -u japanese-trainer | grep -q 'file for API_TOKEN is empty'")
    machine.fail("journalctl -b -u japanese-trainer -u japanese-trainer-anki | grep -iE 'sync failed|not permitted|denied'")
  '';
}
