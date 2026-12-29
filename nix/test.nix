# The trainer in a VM, with a deck exported from Anki. The AI is reached over HTTPS with a private CA, as the
# sandbox must let through name lookups and the host's certificates. Run with `nix flake check -L`.
{ self, pkgs }:

let
  certs = pkgs.runCommand "test-certs" { nativeBuildInputs = [ pkgs.openssl ]; } ''
    mkdir $out && cd $out
    openssl req -x509 -newkey rsa:2048 -nodes -days 36500 -subj "/CN=Test CA" -keyout ca.key -out ca.pem
    openssl req -newkey rsa:2048 -nodes -subj "/CN=ai.test" -keyout key.pem -out csr.pem
    echo "subjectAltName=DNS:sync.test,DNS:ai.test,DNS:idm.test,DNS:trainer.test" > ext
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
    networking.hosts."127.0.0.1" = [ "ai.test" "sync.test" ];
    services.nginx = {
      enable = true;
      clientMaxBodySize = "100m";
      virtualHosts."sync.test" = https { "/".proxyPass = "http://127.0.0.1:27701"; };
      virtualHosts."ai.test" = https {
        "= /v1/responses".alias = pkgs.writeText "reply.json" aiReply;
        "= /deck.apkg".alias = ../cards/fixtures/scheduled.apkg;
      };
      # Lets the static reply above answer POST requests.
      appendHttpConfig = "error_page 405 =200 $uri;";
    };
    environment.etc."ai-key".text = "key";
    services.japanese-trainer = {
      enable = true;
      ankiSyncUrl = "https://sync.test";
      ai = {
        baseUrl = "https://ai.test/v1";
        model = "test";
        apiKeyFile = "/etc/ai-key";
      };
    };
  };
  # With login on, and allowed to talk to nothing but itself. There is no Kanidm here, so
  # this covers getting to the login, and that nothing works without one.
  nodes.locked = {
    imports = [ self.nixosModules.default ];
    security.pki.certificateFiles = [ "${certs}/ca.pem" ];
    services.nginx = {
      enable = true;
      virtualHosts."idm.test" = https { "/".root = idm; };
      # As in docs/guide.md.
      recommendedProxySettings = true;
      virtualHosts."trainer.test" = https {
        "/".proxyPass = "http://127.0.0.1:8787";
        "= /api/cards/import" = {
          proxyPass = "http://127.0.0.1:8787";
          extraConfig = ''
            client_max_body_size 2g;
            proxy_request_buffering off;
          '';
        };
      };
    };
    environment.etc."oidc-secret".text = "secret";
    environment.etc."api-token".text = "token";
    environment.etc."albedo-token".text = "daemon";
    environment.etc."empty".text = "\n";
    virtualisation.fileSystems."/var/lib/private/japanese-trainer" = {
      device = "tmpfs";
      fsType = "tmpfs";
    };
    time.timeZone = "Asia/Tokyo";
    services.japanese-trainer = {
      enable = true;
      publicUrl = [ "https://trainer.test" "https://trainer.home.test" ];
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
        owner = "me@idm.test";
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

    machine.wait_for_unit("japanese-trainer.service")
    machine.wait_for_open_port(8787)
    machine.succeed("curl -sf localhost:8787/ | grep -q 'Japanese Practice'")

    # The cards' own program runs in the sandbox, and may write there.
    out = machine.succeed("curl -sf 'localhost:8787/api/cards/import?schedule' --data-binary @${../cards/fixtures/scheduled.apkg}")
    assert json.loads(out)["added"] == 25, out
    notes = anki("notesInfo", notes=anki("findNotes", query="犬"))
    assert notes[0]["fields"]["Word Meaning"]["value"] == "dog", notes
    review = json.loads(machine.succeed("curl -sf localhost:8787/api/review/start -d '{}'"))
    answer = json.dumps({"session": review["session"], "turn": 1, "grade": 3})
    assert json.loads(machine.succeed(f"curl -sf localhost:8787/api/review/answer -d '{answer}'"))["turn"] == 2

    # The same deck from a link, also by https.
    machine.succeed("curl -sf localhost:8787/api/cards/download -d '{\"link\": \"https://ai.test/deck.apkg\"}'")
    machine.wait_until_succeeds("curl -sf localhost:8787/api/cards/download | grep -vq '\"ended\":0'", timeout=60)
    out = machine.succeed("curl -sf localhost:8787/api/cards/download")
    assert (json.loads(out)["download"]["done"] or {}).get("found") == 25, out

    # And they go to Anki's own sync server, by https with the host's certificates.
    machine.wait_for_open_port(27701)
    suggested = json.loads(machine.succeed("curl -sf localhost:8787/api/cards"))["sync"]["server"]
    login = json.dumps({"server": suggested, "username": "me", "password": "secret"})
    sync = json.loads(machine.succeed(f"curl -sf localhost:8787/api/cards/sync/connect -d '{login}'"))["sync"]
    assert suggested == "https://sync.test/" and sync["last"] and not sync["error"] and not sync["choose"], sync

    # What was learned and the cards survive a restart.
    machine.succeed("curl -sf localhost:8787/api/notes -d '{\"author\": \"test\", \"text\": \"mixes up シ and ツ\"}'")
    machine.succeed("systemctl restart japanese-trainer")
    machine.wait_for_open_port(8787)
    machine.succeed("curl -sf localhost:8787/api/profile | grep -q 'mixes up'")
    assert len(anki("findNotes", query="")) == 25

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
    assert config["login"] == {"user": None, "account": None, "tier": None} and not config["tutor"] and config["ai"] is None, config
    # The token for agents doesn't open the tutor.
    for request in ["'localhost:8787/api/story/chat?day=2026-01-01'", "localhost:8787/api/story/chat -d '{}'"]:
        code = locked.succeed(f"curl -s -o /dev/null -w '%{{http_code}}' -H 'Authorization: Bearer token' {request}")
        assert code == "401", code

    # Behind nginx, nobody can leave large files without a login.
    locked.succeed("truncate -s 300M /root/large")
    upload = "curl -s -o /dev/null -w '%{http_code}' --resolve trainer.test:443:127.0.0.1 --data-binary @/root/large https://trainer.test"
    assert locked.succeed(f"{upload}/api/sync") == "413"
    _, code = locked.execute(f"{upload}/api/cards/import")
    assert code == "401", code
    locked.fail("journalctl -b -u nginx | grep -q 'buffered to a temporary file'")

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
        # A throwaway user, from the range systemd takes them from.
        uid = int(status.split("Uid:\t")[1].split()[0])
        assert 61184 <= uid <= 65519, status
        # Its root holds nothing of the host's beyond what the module binds.
        etc = set(node.succeed(f"find /proc/{pid}/root/etc -mindepth 1 -maxdepth 1 -printf '%f\\n'").split())
        assert etc <= {"hosts", "nsswitch.conf", "resolv.conf", "ssl"}, etc
        for path in ["bin/sh", "run/current-system", "home"]:
            node.fail(f"test -e /proc/{pid}/root/{path}")
        # 0 is locked down, 10 is wide open.
        print(node.succeed(f"systemd-analyze security --no-pager {unit} | tail -n 1"))
        node.succeed(f"systemd-analyze security --no-pager --threshold=11 {unit}")

    sandboxed(machine, "japanese-trainer")
    sandboxed(locked, "japanese-trainer")
    locked.succeed("systemctl show -P IPAddressDeny japanese-trainer | grep -q '0.0.0.0/0'")

    # It never starts without its state, if that is a mount of its own.
    locked.succeed("systemctl stop japanese-trainer && umount /var/lib/private/japanese-trainer")
    locked.succeed("systemctl start japanese-trainer && mountpoint /var/lib/private/japanese-trainer")

    # With an unusable secret it doesn't start, rather than start without protection.
    locked.succeed("mkdir -p /run/systemd/system/japanese-trainer.service.d")
    locked.succeed("printf '[Service]\\nRestart=no\\nLoadCredential=\\nLoadCredential=oidc-secret:/etc/oidc-secret\\nLoadCredential=albedo-token:/etc/albedo-token\\nLoadCredential=api-token:/etc/empty\\n' > /run/systemd/system/japanese-trainer.service.d/test.conf")
    locked.succeed("systemctl daemon-reload")
    locked.execute("systemctl restart japanese-trainer")
    locked.wait_until_succeeds("systemctl is-failed japanese-trainer")
    locked.succeed("journalctl -b -u japanese-trainer | grep -q 'file for API_TOKEN is empty'")
    machine.fail("journalctl -b -u japanese-trainer | grep -iE 'not permitted|denied|panicked'")
  '';
}
