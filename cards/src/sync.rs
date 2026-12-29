//! Syncing with a server for Anki, as Anki's own apps do. Every call names the server, so none ever goes to AnkiWeb by default.

use std::future::Future;
use std::net::{IpAddr, SocketAddr};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anki::collection::{Collection, CollectionBuilder};
use anki::error::AnkiError;
use anki::media::MediaManager;
use anki::sync::collection::normal::SyncActionRequired;
use anki::sync::http_client::HttpSyncClient;
use anki::sync::login::{sync_login, SyncAuth};
use anki::sync::media::syncer::MediaSyncer;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::redirect::Policy;
use reqwest::{Client, Url};
use serde_json::{json, Value};

use crate::collection::{text, Failure, Outcome};

const CONNECT: Duration = Duration::from_secs(5);
/** Without anything arriving. Nobody can use the cards meanwhile. */
const STALL_SECS: u32 = 20;

fn wait<T>(work: impl Future<Output = Result<T, AnkiError>>) -> Result<T, Failure> {
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| Failure::new(e.to_string()))?;
    Ok(runtime.block_on(work)?)
}

/// Whether an address certainly isn't in the network this runs in. That can only be told for IPv4: at home, devices often have public
/// IPv6 addresses, which only the router keeps others from reaching, and this connects from behind it.
fn is_public(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_broadcast() || ip.is_documentation() || ip.is_multicast())
                && a != 0
                && a < 240
                // Between a provider and its customers, and used by Tailscale.
                && !(a == 100 && (64..128).contains(&b))
                && !(a == 192 && b == 0 && c == 0)
                && !(a == 198 && (b == 18 || b == 19))
        }
        IpAddr::V6(_) => false,
    }
}

/// Finds only public addresses. Checked here, as a name could mean something else by the time it's used if it was looked up before.
struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let found: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.filter(|a| is_public(a.ip())).collect();
            if found.is_empty() {
                return Err(NOT_PUBLIC.into());
            }
            Ok(Box::new(found.into_iter()) as Addrs)
        })
    }
}

const NOT_PUBLIC: &str = "no public IPv4 address";

/// `private`: whether servers on the trainer's own network are fine. They aren't for everybody, as this connects from inside of it.
fn client(params: &Value) -> Result<Client, Failure> {
    // A redirect could lead anywhere, and no sync server needs one.
    let builder = Client::builder().connect_timeout(CONNECT).redirect(Policy::none());
    let builder = if params["private"].as_bool().unwrap_or(false) {
        builder
    } else {
        // Written as a number, it isn't looked up.
        let host = url(params)?.host_str().unwrap_or_default().trim_matches(['[', ']']).parse::<IpAddr>();
        if host.is_ok_and(|ip| !is_public(ip)) {
            return Err(Failure::new("The sync server has to have a public IPv4 address."));
        }
        builder.no_proxy().dns_resolver(Arc::new(PublicOnly))
    };
    builder.build().map_err(|e| Failure::new(e.to_string()))
}

fn url(params: &Value) -> Result<Url, Failure> {
    Url::parse(text(params, "url")?).map_err(|_| Failure::new("The address of the sync server makes no sense."))
}

fn auth(params: &Value) -> Result<SyncAuth, Failure> {
    Ok(SyncAuth { hkey: text(params, "key")?.to_owned(), endpoint: Some(url(params)?), io_timeout_secs: Some(STALL_SECS) })
}

/// Trades a password for a key, so that only that has to be kept.
pub fn login(params: &Value) -> Outcome {
    let endpoint = url(params)?.to_string();
    let done = wait(sync_login(text(params, "username")?, text(params, "password")?, Some(endpoint), client(params)?))?;
    Ok(json!({ "key": done.hkey }))
}

pub enum Next {
    Done,
    /// The copies have no common past, so one has to replace the other. Which of the two that may be:
    Replace { there: bool, here: bool },
}

/// Exchanges what changed on either side.
pub fn exchange(col: &mut Collection, params: &Value) -> Result<Next, Failure> {
    let out = wait(col.normal_sync(auth(params)?, client(params)?))?;
    Ok(match out.required {
        SyncActionRequired::FullSyncRequired { upload_ok, download_ok } => Next::Replace { there: upload_ok, here: download_ok },
        _ => Next::Done,
    })
}

/// Replaces the server's copy. The collection has to be opened again afterwards, also when it fails.
pub fn upload(col: Collection, params: &Value) -> Result<(), Failure> {
    wait(col.full_upload(auth(params)?, client(params)?))
}

/// Replaces the copy here, once the server's has arrived and is sound. Has to be opened again as well.
pub fn download(col: Collection, params: &Value) -> Result<(), Failure> {
    wait(col.full_download(auth(params)?, client(params)?))
}

/// What Anki knows about the media on a server is only true for that server and user. With another one it would take files for sent that
/// never were, so it starts over, as Anki does after logging out. Only looks at the files again; none are removed.
fn forget_other_server(dir: &Path, place: &str) -> std::io::Result<()> {
    let known = dir.join("collection.media-of");
    if std::fs::read_to_string(&known).is_ok_and(|p| p == place) {
        return Ok(());
    }
    // The database itself goes last, so that it never meets a journal that isn't its own.
    for name in ["collection.mdb-wal", "collection.mdb-shm", "collection.mdb"] {
        match std::fs::remove_file(dir.join(name)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    std::fs::create_dir_all(dir)?;
    std::fs::write(known, place)
}

/// Recordings and pictures. They have a database of their own, so the cards can be used meanwhile.
pub fn media(dir: &Path, params: &Value) -> Outcome {
    let place = format!("{}\n{}", url(params)?, text(params, "username")?);
    forget_other_server(dir, &place).map_err(|e| Failure::new(e.to_string()))?;
    let manager = MediaManager::new(dir.join("collection.media"), dir.join("collection.mdb"))?;
    // Only there to report progress to.
    let progress = CollectionBuilder::default().build()?.new_progress_handler();
    let mut syncer = MediaSyncer::new(manager, progress, HttpSyncClient::new(auth(params)?, client(params)?))?;
    wait(syncer.sync(None))?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::*;

    #[test]
    fn tells_public_addresses_apart() {
        for ip in ["1.1.1.1", "203.0.114.1", "::ffff:8.8.8.8"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in [
            "127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::",
            "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "2001::1", "2001:db8::1", "ff02::1",
            // May be a device next to this one.
            "2606:4700::1111", "2a01:4f8::1",
        ] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
    }

    /// How often somebody connects while this logs in. They are only hung up on, or sent on to `to`.
    fn visits(url: &str, listener: &TcpListener, private: bool, to: Option<&str>) -> usize {
        listener.set_nonblocking(true).unwrap();
        let params = json!({ "url": url, "username": "a", "password": "b", "private": private });
        let asking = std::thread::spawn(move || login(&params).unwrap_err());
        let mut came = 0;
        loop {
            let done = asking.is_finished();
            while let Ok((mut stream, _)) = listener.accept() {
                came += 1;
                if let Some(to) = to {
                    stream.set_nonblocking(false).unwrap();
                    let _ = stream.read(&mut [0; 4096]);
                    let _ = write!(stream, "HTTP/1.1 302 x\r\nlocation: {to}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
                }
            }
            if done {
                return came;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn listen() -> (TcpListener, u16) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        (listener, port)
    }

    #[test]
    fn stays_out_of_the_own_network_unless_allowed() {
        let (listener, port) = listen();
        for host in ["127.0.0.1", "localhost", "2130706433", "0x7f.1"] {
            let url = format!("http://{host}:{port}/");
            assert_eq!(visits(&url, &listener, false, None), 0, "{host}");
            assert!(visits(&url, &listener, true, None) > 0, "{host}");
        }
        for host in ["[::1]", "[2606:4700::1111]"] {
            let params = json!({ "url": format!("http://{host}:9/"), "username": "a", "password": "b", "private": false });
            assert!(login(&params).unwrap_err().message.contains("public IPv4 address"), "{host}");
        }
    }

    #[test]
    fn is_not_sent_on_to_somewhere_else() {
        let ((first, port), (second, other)) = (listen(), listen());
        second.set_nonblocking(true).unwrap();
        assert!(visits(&format!("http://127.0.0.1:{port}/"), &first, true, Some(&format!("http://127.0.0.1:{other}/"))) > 0);
        assert!(second.accept().is_err());
    }
}
