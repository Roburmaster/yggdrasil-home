// The Android wall panel app that this version of the add-on brings along. The file is a public
// release, pinned by SHA-256. It is checked again here, so a damaged copy is never handed out.

import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const APK = 'wallpanel.apk'
export const MANIFEST = 'wallpanel.json'
const MAX_BYTES = 50 * 1024 * 1024
const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/
const REPORT = /^wallpanel\/([\d.]{1,19}); update=(auto|manual|failed)$/

export function validRelease(value) {
  return value !== null && typeof value === 'object' &&
    Number.isSafeInteger(value.versionCode) && value.versionCode > 0 && VERSION.test(value.versionName) &&
    Number.isSafeInteger(value.size) && value.size > 0 && value.size <= MAX_BYTES &&
    /^[0-9a-f]{64}$/.test(value.sha256) &&
    typeof value.url === 'string' && value.url.startsWith('https://github.com/')
}

export function matches(release, bytes) {
  return bytes.length === release.size && createHash('sha256').update(bytes).digest('hex') === release.sha256
}

export function validApp(app) {
  return app !== null && typeof app === 'object' && VERSION.test(app.version) &&
    ['auto', 'manual', 'failed'].includes(app.update)
}

// What the app says about itself with each status check. `auto`: it can install an update alone.
// `manual`: someone must confirm on the tablet. `failed`: it has given up on the offered version.
export function reportedApp(header) {
  const match = typeof header === 'string' && REPORT.exec(header)
  const app = match && { version: match[1], update: match[2] }
  return app && validApp(app) ? app : null
}

export async function readRelease(manifest) {
  const release = JSON.parse(await fs.readFile(manifest, 'utf8'))
  if (!validRelease(release)) throw new Error('Invalid wall panel manifest')
  const { versionCode, versionName, size, sha256, url } = release
  return { versionCode, versionName, size, sha256, url }
}

// Resolves to null when the add-on was built without the app, as in local development.
export async function loadWallpanel(directory) {
  try {
    const release = await readRelease(path.join(directory, MANIFEST))
    const bytes = await fs.readFile(path.join(directory, APK))
    if (!matches(release, bytes)) throw new Error('Wall panel app does not match its checksum')
    return { release, bytes }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Wall panel app unavailable:', error.message)
    return null
  }
}

// Used by the Dockerfile: node wallpanel.mjs <manifest> <directory>
async function download(manifest, directory) {
  const release = await readRelease(manifest)
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(release.url, { signal: AbortSignal.timeout(120_000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (!matches(release, bytes)) throw new Error('The download does not match ' + release.sha256)
      await fs.mkdir(directory, { recursive: true })
      await fs.writeFile(path.join(directory, APK), bytes)
      await fs.copyFile(manifest, path.join(directory, MANIFEST))
      console.log(`Wall panel app ${release.versionName}, SHA-256 ${release.sha256}`)
      return
    } catch (error) {
      if (attempt === 4) throw error
      console.error(`Attempt ${attempt} failed: ${error.message}`)
      await new Promise(resolve => setTimeout(resolve, attempt * 3000))
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await download(process.argv[2], process.argv[3])
