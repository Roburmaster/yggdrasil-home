import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { validTabletAccess, validUserAccess } from './userAccess.mjs'

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validFloor = floor => record(floor) && Array.isArray(floor.rooms) &&
  floor.rooms.every(record) && Array.isArray(floor.nodes) && floor.nodes.every(record)
const validators = {
  floorplan: value => record(value) && (Array.isArray(value.floors)
    ? value.floors.length > 0 && value.floors.every(validFloor)
    : validFloor(value)),
  layout: value => record(value) && Array.isArray(value.views) && value.views.length > 0 &&
    value.views.every(view => record(view) && Array.isArray(view.cards) && view.cards.every(record)),
  bindings: value => record(value) && Object.values(value).every(id => typeof id === 'string'),
  userAccess: validUserAccess,
  tabletAccess: validTabletAccess,
  lang: value => value === 'en' || value === 'nb',
  // Ratatosk inbox acknowledgement: a timestamp (seconds) and up to 500 dismissed device ids.
  ratatosk: value => record(value) && Number.isFinite(value.acknowledgedAt) && value.acknowledgedAt >= 0 &&
    Array.isArray(value.dismissed) && value.dismissed.length <= 500 &&
    value.dismissed.every(id => typeof id === 'string' && id.length <= 128) &&
    Object.keys(value).every(key => key === 'acknowledgedAt' || key === 'dismissed'),
}

function validFields(data) {
  return Object.entries(validators).every(([key, validate]) => !Object.hasOwn(data, key) || validate(data[key]))
}

export function createStorage(file) {
  let queue = Promise.resolve()
  let seenFile = false

  async function read() {
    let contents
    try {
      contents = await fs.readFile(file, 'utf8')
    } catch (error) {
      if (!seenFile && error.code === 'ENOENT') return { updatedAt: null, revisions: {} }
      throw error
    }
    seenFile = true
    const state = JSON.parse(contents)
    if (!record(state) || !validFields(state) ||
        !Object.keys(validators).some(key => Object.hasOwn(state, key)) ||
        ('revisions' in state && (!record(state.revisions) ||
          !Object.values(state.revisions).every(id => typeof id === 'string')))) {
      throw new Error('Invalid stored state')
    }
    return { revisions: {}, ...state }
  }

  async function commit(body) {
    if (!record(body) || !validFields(body)) return 400
    const keys = Object.keys(body).filter(key => key !== 'revisions')
    if (!keys.length || keys.some(key => !Object.hasOwn(validators, key))) return 400
    if (!record(body.revisions) || keys.some(key => !Object.hasOwn(body.revisions, key))) return 428

    const state = await read()
    const revisions = {}
    for (const key of keys) {
      if (body.revisions[key] !== (state.revisions[key] ?? null)) return 409
      state[key] = body[key]
      revisions[key] = state.revisions[key] = randomUUID()
    }
    state.updatedAt = new Date().toISOString()
    const tmp = file + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(tmp, JSON.stringify(state), { flag: 'wx', mode: 0o600, flush: true })
      await fs.rename(tmp, file)
      seenFile = true
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
    return { ok: true, updatedAt: state.updatedAt, revisions }
  }

  async function performReset() {
    await read()
    await fs.rm(file, { force: true })
    seenFile = false
    return { ok: true }
  }

  function write(body) {
    const result = queue.then(() => commit(body))
    queue = result.catch(() => {})
    return result
  }

  function reset() {
    const result = queue.then(() => performReset())
    queue = result.catch(() => {})
    return result
  }

  return { read, write, reset }
}
