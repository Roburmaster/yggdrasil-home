// Durable keys for named wall tablets and PCs. A key is shown once, to the device that
// paired. Only its SHA-256 hash is stored, so neither the file nor a backup can sign in.

import fs from 'node:fs/promises'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { validApp } from './wallpanel.mjs'
import { validPlug } from './charging.mjs'

const HOUR = 3600_000
const DAY = 24 * HOUR
const UNUSED_LIMIT = 90 * DAY // a device that has been away this long must pair again
const ROTATE_AFTER = 7 * DAY
// A replaced key works a little longer, because browsers write storage to disk with a delay
// and a tablet that loses power can come back with the old key.
const GRACE = DAY
const SAVE_SEEN_EVERY = HOUR // limits wear on SD cards

const HEX = /^[0-9a-f]{64}$/ // both keys and their hashes
const sha256 = key => createHash('sha256').update(key).digest('hex')
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const time = value => Number.isSafeInteger(value) && value >= 0

// Returns the cleaned name, or null when it cannot be used.
export function deviceName(value) {
  if (typeof value !== 'string' || value.length > 200) return null
  const name = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()
  return name && name.length <= 40 ? name : null
}

function validDevice(device) {
  return record(device) && typeof device.id === 'string' && device.id.length > 0 && device.id.length <= 64 &&
    deviceName(device.name) === device.name && HEX.test(device.hash) &&
    time(device.createdAt) && time(device.seenAt) && time(device.keyAt) &&
    (device.app === undefined || validApp(device.app)) &&
    (device.plug === undefined || validPlug(device.plug)) &&
    (device.nextHash === undefined || HEX.test(device.nextHash)) &&
    (device.oldHash === undefined || (HEX.test(device.oldHash) && time(device.oldUntil)))
}

export function createDevices(file) {
  let devices = new Map()
  let ready = false
  // Set when memory is ahead of the file, so that flush() can try again.
  let dirty = false
  let queue = Promise.resolve()

  // An absent file means that nothing is paired. Any other problem refuses every device
  // until the file is readable again or an administrator disconnects all of them.
  async function load() {
    if (ready) return true
    try {
      const contents = await fs.readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      const stored = contents === null ? { version: 1, devices: [] } : JSON.parse(contents)
      if (!record(stored) || stored.version !== 1 || !Array.isArray(stored.devices) ||
          !stored.devices.every(validDevice)) throw new Error('Invalid device file')
      if (ready) return true // cleared by an administrator while the file was being read
      devices = new Map(stored.devices.map(device => [device.id, device]))
      ready = true
    } catch (error) {
      console.error('Tablet devices unavailable:', error.code ?? error.name)
    }
    return ready
  }

  // Single writer. Always stores the newest state, so queued saves cannot go backwards.
  function save() {
    dirty = true
    const result = queue.then(async () => {
      const tmp = file + '.' + randomUUID() + '.tmp'
      dirty = false
      try {
        const contents = JSON.stringify({ version: 1, devices: [...devices.values()] })
        await fs.writeFile(tmp, contents, { flag: 'wx', mode: 0o600, flush: true })
        await fs.rename(tmp, file)
      } catch (error) {
        dirty = true
        throw error
      } finally {
        await fs.rm(tmp, { force: true }).catch(() => {})
      }
    })
    queue = result.catch(() => {})
    return result
  }

  const saveSoon = () => { save().catch(error => console.error('Tablet devices not saved:', error.code ?? error.name)) }
  const expired = device => Date.now() - device.seenAt > UNUSED_LIMIT

  function touch(id) {
    const device = devices.get(id)
    if (!device) return
    const now = Date.now()
    // Never backwards: a host without a battery clock can start in the past, and the device
    // would then look long gone as soon as the clock is corrected.
    if (now - device.seenAt < SAVE_SEEN_EVERY) return
    device.seenAt = now
    saveSoon()
  }

  // The wall panel app's version, and whether it can update itself. Stored only when it changes.
  function report(id, app) {
    const device = devices.get(id)
    if (!device || (device.app?.version === app.version && device.app.update === app.update)) return
    device.app = app
    saveSoon()
  }

  // The device that holds this key, or null.
  function find(key) {
    if (!ready || typeof key !== 'string' || !HEX.test(key)) return null
    const hash = sha256(key)
    for (const device of devices.values()) {
      const replaced = device.oldHash === hash && Date.now() < device.oldUntil
      if (device.hash !== hash && device.nextHash !== hash && !replaced) continue
      if (expired(device)) return null
      if (device.nextHash === hash) {
        // First use proves that the device received its new key. Only now retire the old one.
        Object.assign(device, { oldHash: device.hash, oldUntil: Date.now() + GRACE, hash, keyAt: Date.now() })
        delete device.nextHash
        saveSoon()
      }
      touch(device.id)
      return { id: device.id, name: device.name, rotate: replaced || Date.now() - device.keyAt > ROTATE_AFTER }
    }
    return null
  }

  // Nothing is handed out before it is stored: a key that a restart would forget is useless.
  async function add(name) {
    if (!ready) throw new Error('Device file unavailable')
    for (const device of devices.values()) if (expired(device)) devices.delete(device.id)
    const key = randomBytes(32).toString('hex')
    const now = Date.now()
    const device = { id: randomUUID(), name, hash: sha256(key), createdAt: now, seenAt: now, keyAt: now }
    devices.set(device.id, device)
    try {
      await save()
    } catch (error) {
      devices.delete(device.id)
      throw error
    }
    // Disconnected by an administrator while it was being stored.
    if (!devices.has(device.id)) throw new Error('Device removed')
    return { key, device: { id: device.id, name } }
  }

  // The current key keeps working until the new one is used, so a lost response is harmless.
  async function rotate(id) {
    const device = devices.get(id)
    if (!ready || !device) throw new Error('Device removed')
    const key = randomBytes(32).toString('hex')
    device.nextHash = sha256(key)
    await save()
    return key
  }

  // Access ends at once, also when the change cannot be stored. The caller must report that
  // failure, because a restart before a successful flush() would bring the device back.
  async function remove(id) {
    if (!ready) throw new Error('Device file unavailable')
    const known = devices.delete(id)
    if (known || dirty) await save()
    return known
  }

  async function clear() {
    devices.clear()
    ready = true
    await save()
  }

  // The smart plug that charges this device.
  const plug = id => devices.get(id)?.plug

  async function setPlug(id, entity) {
    const device = devices.get(id)
    if (!ready || !device) throw new Error('Device removed')
    if (entity) device.plug = entity
    else delete device.plug
    await save()
  }

  // Runs every minute: recovers from a temporary read or write failure.
  async function flush() {
    if (!ready) await load()
    else if (dirty) await save().catch(() => {})
  }

  function list() {
    return [...devices.values()].filter(device => !expired(device))
      .map(({ id, name, createdAt, seenAt, app }) => ({ id, name, createdAt, seenAt, ...(app && { app }) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.createdAt - b.createdAt)
  }

  return { load, find, touch, report, plug, setPlug, add, rotate, remove, clear, flush, list, available: () => ready }
}
