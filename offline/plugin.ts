import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/** Every file of the built app as a path to ask for, with index.html as "/". */
export function appFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.endsWith('.map'))
    .map((f) => join(f.parentPath, f.name).slice(dir.length).replaceAll('\\', '/').replace(/^\/?/, '/'))
    .map((path) => (path === '/index.html' ? '/' : path))
    .sort()
}

/** The service worker for a built app. Any changed file gives it another version, which makes browsers fetch the app again. */
export function workerFor(dir: string): string {
  const files = appFiles(dir)
  const hash = createHash('sha256')
  for (const path of files) hash.update(path).update(readFileSync(join(dir, path === '/' ? 'index.html' : path)))
  const source = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8')
  hash.update(source)
  return source.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 16))).replace("['__FILES__']", JSON.stringify(files))
}

/** Adds sw.js to the build. There is none while developing, where it would only serve old files. */
export function offline(): Plugin {
  let dir = ''
  return {
    name: 'offline',
    apply: 'build',
    configResolved: (config) => void (dir = join(config.root, config.build.outDir)),
    writeBundle: { order: 'post', sequential: true, handler: (options) => writeFileSync(join(options.dir ?? dir, 'sw.js'), workerFor(options.dir ?? dir)) },
  }
}
