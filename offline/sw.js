/*
 * Keeps the app on the device, so it opens without a connection. Never touches /api: what is answered meanwhile
 * waits in the outbox (src/lib/outbox.svelte.ts). The build fills in VERSION and FILES (plugin.ts).
 */
const VERSION = '__VERSION__'
const FILES = ['__FILES__']
const PREFIX = 'trainer-app-'
const CACHE = PREFIX + VERSION
/** After this long, a bad connection counts as none. */
const PATIENCE = 4000

// Files under assets/ have their content's hash in the name; the others have to come from the server.
// Sent elsewhere, such as to a login page, is not the app: then the installed version stays.
const fresh = (path) => new Request(path, { cache: path.startsWith('/assets/') ? 'default' : 'reload', redirect: 'error' })
const kept = async (path) => (await caches.open(CACHE)).match(path, { ignoreVary: true })

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map(fresh)))))

// Runs once no page uses the previous version any more, so nothing is taken away from an open one.
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))),
)

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname === '/') e.respondWith(page(e.request))
  else if (url.pathname.startsWith('/assets/')) e.respondWith(asset(url.pathname).then((res) => res ?? fetch(e.request)))
  else if (FILES.includes(url.pathname)) e.respondWith(kept(url.pathname).then((res) => res ?? fetch(e.request)))
})

/** From any version: the page may be newer than this worker, while the next one waits with the page's files. */
async function asset(path) {
  for (const name of await caches.keys()) {
    const res = name.startsWith(PREFIX) && (await (await caches.open(name)).match(path, { ignoreVary: true }))
    if (res) return res
  }
}

/** The page comes from the server when it can, so a new version shows up right away. */
async function page(request) {
  const live = fetch(request).then(async (res) => {
    // All of it has to arrive in time, not just the beginning. A redirect has nothing to read.
    if (res.body) await res.clone().arrayBuffer()
    return res
  })
  const late = new Promise((r) => setTimeout(r, PATIENCE))
  // A proxy answers 502 when the server behind it is down.
  const res = await Promise.race([live, late]).catch(() => null)
  if (res && res.status < 500) return res
  return (await kept('/')) ?? live
}
