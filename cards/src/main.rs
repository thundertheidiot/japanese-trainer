//! Everyone's Anki collections, for the trainer's server.
//!
//! The server starts this once and writes one JSON request per line; each gets one JSON line back, in whatever order they
//! are done. Anki's own library does the importing, scheduling, searching and undoing. The read-only actions answer in the
//! shapes AnkiConnect uses, as that is what the trainer already speaks.
//!
//! Every account has a directory of its own with an ordinary Anki collection in it, and a thread of its own while it is in
//! use, so nobody waits for somebody else's import.

mod collection;
mod sync;

use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::time::Duration;

use collection::{Cards, Failure};
use serde::Deserialize;
use serde_json::{json, Value};

/// A collection nobody used for this long is closed. What could still be undone is final then.
const IDLE: Duration = Duration::from_secs(30 * 60);

#[derive(Deserialize)]
struct Request {
    id: u64,
    account: String,
    action: String,
    #[serde(default)]
    params: Value,
}

fn reply(id: u64, result: Result<Value, Failure>) {
    let line = match result {
        Ok(result) => json!({ "id": id, "result": result }),
        Err(e) => json!({ "id": id, "error": e.message, "conflict": e.conflict }),
    };
    let mut out = std::io::stdout().lock();
    // The server is gone if this fails, and stdin ends with it.
    let _ = writeln!(out, "{line}").and_then(|()| out.flush());
}

fn work(dir: PathBuf) -> Sender<Request> {
    let (tx, rx) = channel::<Request>();
    std::thread::spawn(move || {
        let mut cards: Option<Cards> = None;
        loop {
            match rx.recv_timeout(IDLE) {
                Ok(Request { id, action, params, .. }) => {
                    // A bug in one request mustn't take everybody's cards away. What was open may be in any state, so it's opened anew.
                    let done = catch_unwind(AssertUnwindSafe(|| {
                        if cards.is_none() {
                            cards = Some(Cards::open(&dir)?);
                        }
                        cards.as_mut().unwrap().run(&action, &params)
                    }));
                    reply(id, done.unwrap_or_else(|_| {
                        cards = None;
                        Err(Failure::new("Something went wrong while working on your cards."))
                    }));
                }
                Err(RecvTimeoutError::Timeout) => cards = None,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });
    tx
}

fn main() {
    let root = PathBuf::from(std::env::args_os().nth(1).expect("the directory for the collections"));
    let mut workers: HashMap<String, Sender<Request>> = HashMap::new();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let request: Request = match serde_json::from_str(&line) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("cards: not a request: {e}");
                continue;
            }
        };
        // It becomes the name of a directory.
        if request.account.is_empty() || !request.account.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
            reply(request.id, Err(Failure::new("Not an account")));
            continue;
        }
        // These don't touch the collection, and may take long.
        if matches!(request.action.as_str(), "syncLogin" | "syncMedia") {
            let dir = root.join(&request.account);
            std::thread::spawn(move || {
                let Request { id, action, params, .. } = request;
                let done = catch_unwind(|| if action == "syncLogin" { sync::login(&params) } else { sync::media(&dir, &params) });
                reply(id, done.unwrap_or_else(|_| Err(Failure::new("Something went wrong while syncing."))));
            });
            continue;
        }
        let worker = workers.entry(request.account.clone()).or_insert_with(|| work(root.join(&request.account)));
        if worker.send(request).is_err() {
            eprintln!("cards: a worker is gone");
        }
    }
}
