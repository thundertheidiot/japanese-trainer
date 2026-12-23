# A whole setup in a VM: Anki's own sync server holding a collection, the headless Anki that
# downloads it, and the trainer in front. Run with `nix flake check -L`.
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
    environment.etc."anki-password".text = "secret";
    services.japanese-trainer = {
      enable = true;
      anki = {
        username = "me";
        passwordFile = "/etc/anki-password";
        syncUrl = "http://127.0.0.1:27701/";
      };
    };
    # Started by the test once the sync server has a collection.
    systemd.services.japanese-trainer-anki.wantedBy = pkgs.lib.mkForce [ ];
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
  '';
}
