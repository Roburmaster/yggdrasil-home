import { createStorage, EARLIER_POWER_LIMIT } from './storage.mjs'
import { createVanaheimStorage } from './vanaheimStorage.mjs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const validName = /^(daily|manual|reset|restore)-\d{13}-[a-f0-9-]{36}\.json$/

// Serialize the complete snapshot with project writes, including the three-stage reset.
export function createRecovery(root, storage, graphs, history, now = Date.now) {
  const dir = path.join(root, 'recovery')
  let queue = Promise.resolve()
  let error = false
  function run(task) {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }
  async function list() {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    return (await fs.readdir(dir, { withFileTypes: true }))
      .filter(e => e.isFile() && validName.test(e.name))
      .map(({ name }) => ({ name, kind: name.split('-')[0], at: Number(name.split('-')[1]) }))
      .sort((a,b) => b.at - a.at)
  }
  async function read(name) {
    if (typeof name !== 'string' || !validName.test(name)) {
      const err = new Error('Invalid snapshot name')
      err.statusCode = 400
      throw err
    }
    if (!(await list()).some(e => e.name === name)) {
      const err = new Error('Snapshot not found')
      err.statusCode = 404
      throw err
    }
    const envelope = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'))
    verifyEnvelope(envelope)
    return envelope
  }
  async function save(kind) {
    try {
      const entries = await list()
      const at = now()
      const recent = entries.filter(e => e.kind === kind)
      if (kind === 'daily' && recent[0] && at - recent[0].at < 86400000) {
        return
      }
      const state = await storage.read()
      const fields = Object.fromEntries(['floorplan','layout','bindings','lang','userAccess','tabletAccess','powerLimit','theme']
        .filter(k => Object.hasOwn(state,k)).map(k => [k,state[k]]))
      const documents = []
      for (const { id } of await graphs.list()) {
        const value = await graphs.read(id)
        if (!value?.graph) throw Error()
        documents.push(value.graph)
      }
      if (!documents.length && !Object.keys(fields).length) return null
      const data = { schema: 1, at, kind, fields, graphs: documents }
      const name = kind + '-' + at + '-' + randomUUID() + '.json'
      const tmp = path.join(dir, name + '.tmp')
      try {
        await fs.writeFile(tmp, JSON.stringify({ data, sha256: digest(data) }), { flag: 'wx', mode: 0o600, flush: true })
        await fs.rename(tmp, path.join(dir,name))
      } finally { await fs.rm(tmp, { force: true }).catch(() => {}) }
      await read(name)
      for (const old of recent.slice(kind === 'daily' ? 6 : 0)) await fs.unlink(path.join(dir,old.name))
      history.event('snapshot')
      error = false
      return name
    } catch (err) {
      error = true
      history.event('snapshot_error')
      throw err
    }
  }
  async function restore(source) {
    const envelope = typeof source?.name === 'string'
      ? await read(source.name)
      : source?.envelope
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      const err = new Error('Invalid snapshot payload')
      err.statusCode = 400
      throw err
    }
    // Pre-validate checksum, dashboard fields, and every Vanaheim graph in an isolated temp dir first.
    let staged = null
    try {
      staged = await recoverProject(envelope, os.tmpdir())
    } catch (err) {
      const bad = new Error(err?.message || 'Invalid project snapshot')
      bad.statusCode = 400
      throw bad
    } finally {
      if (staged) await fs.rm(staged, { recursive: true, force: true }).catch(() => {})
    }
    // Fail closed if live storage or graphs are currently unreadable/corrupt, then take a pre-restore safety snapshot.
    await graphs.verify()
    const { userAccess, tabletAccess, theme, powerLimit = EARLIER_POWER_LIMIT } = await storage.read()
    const safetySnapshot = await save('restore')
    const { fields: snapshotFields = {}, graphs: restoredGraphs = [] } = envelope.data
    // Older snapshots have no access choices. Keep the current ones so that a
    // restore never silently gives users or tablets more access. The theme is also kept.
    const fields = { ...(userAccess && { userAccess }), ...(tabletAccess && { tabletAccess }), ...(theme && { theme }), ...snapshotFields }
    if (Object.keys(fields).length) fields.powerLimit ??= powerLimit
    await storage.reset()
    if (Object.keys(fields).length) {
      const revisions = Object.fromEntries(Object.keys(fields).map(k => [k, null]))
      const result = await storage.write({ ...fields, revisions })
      if (!result?.ok) throw new Error('Restore dashboard failed')
      await storage.read()
    }
    await graphs.reset()
    for (const graph of restoredGraphs) {
      const result = await graphs.write(graph.id, { revision: null, graph })
      if (!result?.ok) throw new Error('Restore graph failed')
    }
    await graphs.verify()
    history.event('project_restored')
    return {
      ok: true,
      safetySnapshot,
      restoredFields: Object.keys(fields),
      restoredGraphs: restoredGraphs.length,
      bindings: fields.bindings ?? {},
    }
  }
  return { run, list, read, save, restore, failed: () => error }
}

function verifyEnvelope(envelope) {
  if (!envelope || typeof envelope !== 'object' || envelope.data?.schema !== 1 || digest(envelope.data) !== envelope.sha256) {
    throw Error('Invalid project snapshot')
  }
}

// Offline recovery never opens a running data directory. Return only after all writes verify.
export async function recoverProject(envelope, parent) {
  verifyEnvelope(envelope)
  const fields = envelope.data.fields && typeof envelope.data.fields === 'object' && !Array.isArray(envelope.data.fields)
    ? envelope.data.fields
    : {}
  const graphs = Array.isArray(envelope.data.graphs) ? envelope.data.graphs : []
  if (!Object.keys(fields).length && !graphs.length) throw Error('Empty project snapshot')
  const target = await fs.mkdtemp(path.join(parent, 'recovered-'))
  try {
    const storage = createStorage(path.join(target, 'yggdrasil-state.json'))
    const store = createVanaheimStorage(path.join(target, 'vanaheim'))
    if (Object.keys(fields).length) {
      // Snapshots without a power limit are from before it could be chosen.
      const all = { powerLimit: EARLIER_POWER_LIMIT, ...fields }
      const revisions = Object.fromEntries(Object.keys(all).map(k => [k, null]))
      if (!(await storage.write({ ...all, revisions })).ok) throw Error('Invalid dashboard')
      await storage.read()
    }
    for (const graph of graphs) {
      if (!graph || typeof graph !== 'object' || typeof graph.id !== 'string') throw Error('Invalid graph')
      if (!(await store.write(graph.id, { revision: null, graph })).ok) throw Error('Invalid graph')
    }
    await store.verify()
    return target
  } catch (err) {
    await fs.rm(target, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}
