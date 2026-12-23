"""Headless Anki for the trainer.

Keeps a copy of your collection up to date with your own Anki sync server, using Anki's
own library, no desktop app, and answers the few read-only AnkiConnect actions the trainer uses.
It never uploads a whole collection: when a full sync is needed it always downloads. That is only safe
because it never changes cards. Before it ever records reviews, it must stop replacing a copy that has
unsynced ones.

Not for AnkiWeb, whose terms allow only the official apps.

Environment: ANKI_DATA_DIR, ANKI_USERNAME, ANKI_PASSWORD_FILE, ANKI_SYNC_URL,
ANKI_SYNC_MINUTES (default 15), ANKI_BRIDGE_HOST, ANKI_BRIDGE_PORT.
"""

import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from anki.collection import Collection
from anki.errors import SyncError, SyncErrorKind
from anki.sync_pb2 import SyncAuth, SyncCollectionResponse

# A burst of page loads shouldn't turn into a burst of syncs.
MIN_SYNC_GAP = 60


class Bridge:
    def __init__(self, data_dir: Path, username: str, password: str, endpoint: str):
        data_dir.mkdir(parents=True, exist_ok=True)
        self.key_file = data_dir / "sync-key.json"
        self.username, self.password, self.endpoint = username, password, endpoint
        self.lock = threading.RLock()
        self.last_sync = 0.0
        self.last_try = 0.0
        self.error: str | None = None
        self.col = Collection(str(data_dir / "collection.anki2"))

    # --- syncing ---

    def _auth(self, fresh: bool = False) -> SyncAuth:
        if not fresh and self.key_file.exists():
            saved = json.loads(self.key_file.read_text())
            if saved["username"] == self.username and saved["configured"] == self.endpoint:
                return SyncAuth(hkey=saved["hkey"], endpoint=saved["endpoint"] or None)
        auth = self.col.sync_login(self.username, self.password, self.endpoint)
        self._save(auth)
        return auth

    def _save(self, auth: SyncAuth) -> None:
        self.key_file.touch(mode=0o600)
        self.key_file.write_text(json.dumps({
            "username": self.username, "configured": self.endpoint,
            "hkey": auth.hkey, "endpoint": auth.endpoint or self.endpoint,
        }))

    def _sync_once(self, auth: SyncAuth) -> None:
        out = self.col.sync_collection(auth, sync_media=False)
        if out.new_endpoint:
            auth.endpoint = out.new_endpoint
            self._save(auth)
        kinds = SyncCollectionResponse.ChangesRequired
        if out.required == kinds.FULL_UPLOAD:
            raise RuntimeError("The sync server has no collection yet. Sync your own Anki to it first.")
        if out.required in (kinds.FULL_SYNC, kinds.FULL_DOWNLOAD):
            self.col.close_for_full_sync()
            try:
                self.col.full_upload_or_download(auth=auth, server_usn=None, upload=False)
            finally:
                self.col.reopen(after_full_sync=True)

    def sync(self, force: bool = False) -> dict:
        with self.lock:
            if not force and time.time() - self.last_try < MIN_SYNC_GAP:
                return self.status()
            self.last_try = time.time()
            try:
                try:
                    self._sync_once(self._auth())
                except SyncError as e:
                    if e.kind is not SyncErrorKind.AUTH:
                        raise
                    self._sync_once(self._auth(fresh=True))  # the saved key expired
                self.last_sync, self.error = time.time(), None
            except Exception as e:  # keep serving the copy we have
                self.error = str(e) or type(e).__name__
                print(f"sync failed: {self.error}", file=sys.stderr, flush=True)
            return self.status()

    def status(self) -> dict:
        return {"lastSync": int(self.last_sync * 1000), "error": self.error}

    # --- AnkiConnect actions ---

    def notes_info(self, ids: list[int]) -> list[dict]:
        out = []
        for nid in ids:
            note = self.col.get_note(nid)
            out.append({
                "noteId": nid,
                "modelName": note.note_type()["name"],
                "tags": note.tags,
                "fields": {k: {"value": v, "order": i} for i, (k, v) in enumerate(note.items())},
            })
        return out

    def handle(self, action: str, params: dict):
        if action == "syncStatus":
            return self.status()
        with self.lock:
            match action:
                case "version":
                    return 6
                case "requestPermission":
                    return {"permission": "granted", "version": 6}
                case "sync":
                    return self.sync()
                case "deckNames":
                    return [d.name for d in self.col.decks.all_names_and_ids()]
                case "findNotes":
                    return list(self.col.find_notes(params["query"]))
                case "findCards":
                    return list(self.col.find_cards(params["query"]))
                case "notesInfo":
                    return self.notes_info(params["notes"])
        raise ValueError("unsupported action")


def make_handler(bridge: Bridge):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            try:
                req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                body = {"result": bridge.handle(req["action"], req.get("params") or {}), "error": None}
            except Exception as e:
                body = {"result": None, "error": str(e) or type(e).__name__}
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    return Handler


def main() -> None:
    env = os.environ
    bridge = Bridge(
        Path(env["ANKI_DATA_DIR"]),
        env["ANKI_USERNAME"],
        Path(env["ANKI_PASSWORD_FILE"]).read_text().strip(),
        env["ANKI_SYNC_URL"],
    )
    minutes = float(env.get("ANKI_SYNC_MINUTES") or 15)

    def loop():
        while True:
            bridge.sync(force=True)
            time.sleep(minutes * 60)

    threading.Thread(target=loop, daemon=True).start()
    address = (env.get("ANKI_BRIDGE_HOST") or "127.0.0.1", int(env.get("ANKI_BRIDGE_PORT") or 8765))
    print(f"anki bridge on {address[0]}:{address[1]}", flush=True)
    ThreadingHTTPServer(address, make_handler(bridge)).serve_forever()


if __name__ == "__main__":
    main()
