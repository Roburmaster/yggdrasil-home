// Four-digit PINs for dashboard views. They apply to paired tablets and to Home Assistant
// users who are not administrators. A PIN is stored only as a salted scrypt hash. Because
// it is so short, the limit on attempts is what protects it.

import fs from 'node:fs/promises'
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const OPEN_FOR = 10 * 60_000 // extended by the client while the view is in use
const FREE_ATTEMPTS = 5
const FIRST_WAIT = 60_000 // doubles for every wrong PIN after the free attempts
const LONGEST_WAIT = 3600_000

const PIN = /^[0-9]{4}$/
const HEX = /^[0-9a-f]{32}$/
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const validPin = value => typeof value === 'string' && PIN.test(value)
export const validViewId = value => typeof value === 'string' && value.length > 0 && value.length <= 128

export function createViewLocks(file) {
  let locks = new Map()
  let ready = false
  let queue = Promise.resolve()
  const open = new Map() // client -> Map(view id -> time it closes)
  const failures = new Map() // client and view -> { count, until }

  // An absent file means no locks. Any other problem means that it is unknown which views
  // are locked, and the caller must then refuse to show any.
  async function load() {
    if (ready) return true
    try {
      const contents = await fs.readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      const stored = contents === null ? { version: 1, views: {} } : JSON.parse(contents)
      if (!record(stored) || stored.version !== 1 || !record(stored.views) ||
          !Object.entries(stored.views).every(([id, lock]) => validViewId(id) && record(lock) &&
            HEX.test(lock.salt) && HEX.test(lock.hash))) throw new Error('Invalid view lock file')
      if (ready) return true
      locks = new Map(Object.entries(stored.views))
      ready = true
    } catch (error) {
      console.error('View locks unavailable:', error.code ?? error.name)
    }
    return ready
  }

  // Single writer. Memory changes only after the file has been replaced.
  function update(change) {
    const result = queue.then(async () => {
      const next = await change(new Map(locks))
      const tmp = file + '.' + randomUUID() + '.tmp'
      try {
        await fs.writeFile(tmp, JSON.stringify({ version: 1, views: Object.fromEntries(next) }),
          { flag: 'wx', mode: 0o600, flush: true })
        await fs.rename(tmp, file)
      } finally {
        await fs.rm(tmp, { force: true }).catch(() => {})
      }
      locks = next
    })
    queue = result.catch(() => {})
    return result
  }

  async function set(id, pin) {
    if (!ready) throw new Error('View lock file unavailable')
    await update(async next => {
      if (pin === null) next.delete(id)
      else {
        const salt = randomBytes(16).toString('hex')
        next.set(id, { salt, hash: (await derive(pin, salt, 16)).toString('hex') })
      }
      return next
    })
    // A new PIN also closes the view where it is open.
    for (const views of open.values()) views.delete(id)
    for (const key of failures.keys()) if (key.endsWith('\n' + id)) failures.delete(key)
  }

  async function clear() {
    await update(async () => new Map())
    ready = true
    open.clear()
    failures.clear()
  }

  const isOpen = (client, id) => open.get(client)?.get(id) > Date.now()
  const closed = (client, id) => locks.has(id) && !isOpen(client, id)

  // Returns { ok: true }, { left } (attempts before a pause) or { wait } (seconds).
  async function unlock(client, id, pin) {
    const lock = locks.get(id)
    if (!lock) return { ok: true }
    const key = client + '\n' + id
    const failed = failures.get(key) ?? { count: 0, until: 0 }
    if (failed.until > Date.now()) return { wait: Math.ceil((failed.until - Date.now()) / 1000) }
    // Counted before the slow check, so that parallel requests cannot get extra attempts.
    failed.count++
    const extra = failed.count - FREE_ATTEMPTS
    if (extra >= 0) failed.until = Date.now() + Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** extra)
    failures.set(key, failed)
    const matches = timingSafeEqual(await derive(pin, lock.salt, 16), Buffer.from(lock.hash, 'hex'))
    if (!matches || locks.get(id) !== lock) {
      return extra >= 0 ? { wait: Math.ceil((failed.until - Date.now()) / 1000) } : { left: -extra }
    }
    failures.delete(key)
    if (!open.has(client)) open.set(client, new Map())
    open.get(client).set(id, Date.now() + OPEN_FOR)
    return { ok: true }
  }

  function extend(client, id) {
    if (!isOpen(client, id)) return false
    open.get(client).set(id, Date.now() + OPEN_FOR)
    return true
  }

  return {
    load, set, clear, unlock, extend, closed,
    close: client => { open.delete(client) },
    available: () => ready,
    list: () => [...locks.keys()],
    // Changes whenever a PIN is set, changed or removed.
    revision: () => createHash('sha256').update(JSON.stringify([...locks].map(([id, { salt }]) => [id, salt]))).digest('hex'),
  }
}
