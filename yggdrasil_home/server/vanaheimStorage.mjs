import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const GRAPH_ID_RE = /^[a-z0-9_-]{1,64}$/
const SNAPSHOT_ID_RE = /^\d{13}-[a-f0-9-]{36}$/
const MAX_SNAPSHOTS_PER_GRAPH = 15
const MAX_GRAPH_BYTES = 2 * 1024 * 1024
const VALID_MODES = new Set(['single', 'restart', 'queued', 'parallel'])

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmptyString = value => typeof value === 'string' && value.trim().length > 0

export function isValidGraphId(id) {
  return typeof id === 'string' && GRAPH_ID_RE.test(id)
}

function validNode(node) {
  if (!record(node)) return false
  if (!nonEmptyString(node.id) || !nonEmptyString(node.type)) return false
  if (!record(node.position) || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) return false
  if (!record(node.config)) return false
  if ('label' in node && node.label !== undefined && typeof node.label !== 'string') return false
  if ('disabled' in node && node.disabled !== undefined && typeof node.disabled !== 'boolean') return false
  if ('yamlOverride' in node && node.yamlOverride !== undefined) {
    if (!record(node.yamlOverride) || typeof node.yamlOverride.enabled !== 'boolean' || typeof node.yamlOverride.raw !== 'string') {
      return false
    }
  }
  return true
}

function validEdge(edge) {
  if (!record(edge)) return false
  return (
    nonEmptyString(edge.id) &&
    nonEmptyString(edge.source) &&
    nonEmptyString(edge.sourceHandle) &&
    nonEmptyString(edge.target) &&
    nonEmptyString(edge.targetHandle) &&
    nonEmptyString(edge.pinType)
  )
}

function validMacro(macro) {
  if (!record(macro)) return false
  if (!nonEmptyString(macro.id) || !nonEmptyString(macro.name)) return false
  if ('description' in macro && macro.description !== undefined && typeof macro.description !== 'string') return false
  if (!Array.isArray(macro.inputs) || !macro.inputs.every(record)) return false
  if (!Array.isArray(macro.outputs) || !macro.outputs.every(record)) return false
  if (!Array.isArray(macro.nodes) || !macro.nodes.every(validNode)) return false
  if (!Array.isArray(macro.edges) || !macro.edges.every(validEdge)) return false
  return true
}

function validGraph(graph, expectedId) {
  if (!record(graph)) return false
  if (graph.schemaVersion !== 1) return false
  if (!isValidGraphId(graph.id) || graph.id !== expectedId) return false
  if (!nonEmptyString(graph.name) || graph.name.length > 160) return false
  if ('description' in graph && graph.description !== undefined && typeof graph.description !== 'string') return false
  if (typeof graph.enabled !== 'boolean') return false
  if (!record(graph.automation)) return false
  if (typeof graph.automation.alias !== 'string') return false
  if ('description' in graph.automation && graph.automation.description !== undefined && typeof graph.automation.description !== 'string') {
    return false
  }
  if (!VALID_MODES.has(graph.automation.mode)) return false
  if ('max' in graph.automation && graph.automation.max !== undefined) {
    if (!Number.isInteger(graph.automation.max) || graph.automation.max < 1 || graph.automation.max > 1000) return false
  }
  if (!Array.isArray(graph.nodes) || !graph.nodes.every(validNode)) return false
  if (!Array.isArray(graph.edges) || !graph.edges.every(validEdge)) return false
  if ('variables' in graph && graph.variables !== undefined) {
    if (!Array.isArray(graph.variables) || !graph.variables.every(record)) return false
  }
  if ('macros' in graph && graph.macros !== undefined) {
    if (!Array.isArray(graph.macros) || !graph.macros.every(validMacro)) return false
  }
  if ('deploy' in graph && graph.deploy !== undefined && !record(graph.deploy)) return false
  return true
}

function parseEnvelope(raw, expectedId) {
  const parsed = JSON.parse(raw)
  if (!record(parsed) || !nonEmptyString(parsed.revision) || !nonEmptyString(parsed.updatedAt)) {
    throw new Error('Invalid Vanaheim graph envelope')
  }
  if (!validGraph(parsed.graph, expectedId)) {
    throw new Error('Invalid Vanaheim graph payload')
  }
  return parsed
}

export function createVanaheimStorage(dir) {
  let queue = Promise.resolve()
  const seenIds = new Set()

  function filePathFor(id) {
    const resolved = path.resolve(dir, `${id}.json`)
    const root = path.resolve(dir)
    if (!resolved.startsWith(root + path.sep)) {
      throw new Error('Invalid graph path')
    }
    return resolved
  }

  async function readEntries() {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch (error) {
      if (error.code === 'ENOENT') {
        if (seenIds.size > 0) throw error
        return []
      }
      throw error
    }
    const jsonFiles = entries.filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    const presentIds = new Set()
    const loaded = []
    for (const entry of jsonFiles) {
      const id = entry.name.slice(0, -'.json'.length)
      if (!isValidGraphId(id)) {
        throw new Error(`Unexpected graph filename: ${entry.name}`)
      }
      const raw = await fs.readFile(filePathFor(id), 'utf8')
      const envelope = parseEnvelope(raw, id)
      presentIds.add(id)
      seenIds.add(id)
      loaded.push({ id, envelope })
    }
    for (const prev of seenIds) {
      if (!presentIds.has(prev)) {
        const err = new Error(`Expected Vanaheim graph file missing: ${prev}`)
        err.code = 'ENOENT'
        throw err
      }
    }
    return loaded
  }

  async function readOne(id) {
    if (!isValidGraphId(id)) return 400
    let raw
    try {
      raw = await fs.readFile(filePathFor(id), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT' && !seenIds.has(id)) return null
      throw error
    }
    const envelope = parseEnvelope(raw, id)
    seenIds.add(id)
    return {
      id,
      revision: envelope.revision,
      updatedAt: envelope.updatedAt,
      graph: envelope.graph,
    }
  }

  async function list() {
    const loaded = await readEntries()
    return loaded
      .map(({ id, envelope }) => ({
        id,
        name: envelope.graph.name,
        description: envelope.graph.description ?? '',
        enabled: envelope.graph.enabled,
        mode: envelope.graph.automation.mode,
        nodeCount: envelope.graph.nodes.length,
        edgeCount: envelope.graph.edges.length,
        revision: envelope.revision,
        updatedAt: envelope.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name))
  }

  async function commitWrite(id, body) {
    if (!isValidGraphId(id) || !record(body) || !validGraph(body.graph, id)) return 400
    if (!Object.hasOwn(body, 'revision') || (body.revision !== null && typeof body.revision !== 'string')) {
      return 428
    }

    const current = await readOne(id)
    const currentRevision = current ? current.revision : null
    if (body.revision !== currentRevision) return 409

    const revision = randomUUID()
    const updatedAt = new Date().toISOString()
    const envelope = {
      revision,
      updatedAt,
      graph: {
        ...body.graph,
        updatedAt,
        createdAt: body.graph.createdAt ?? current?.graph?.createdAt ?? updatedAt,
      },
    }
    const serialized = JSON.stringify(envelope)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_GRAPH_BYTES) return 413

    await fs.mkdir(dir, { recursive: true })
    const target = filePathFor(id)
    const tmp = path.join(dir, `.${id}.${randomUUID()}.tmp`)
    try {
      await fs.writeFile(tmp, serialized, { flag: 'wx', mode: 0o600, flush: true })
      await fs.rename(tmp, target)
      seenIds.add(id)
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
    return { ok: true, id, revision, updatedAt }
  }

  async function commitRemove(id, body) {
    if (!isValidGraphId(id) || !record(body)) return 400
    if (typeof body.revision !== 'string' || !body.revision) return 428

    const current = await readOne(id)
    if (!current) return 404
    if (body.revision !== current.revision) return 409

    await fs.rm(filePathFor(id))
    seenIds.delete(id)
    return { ok: true, id }
  }

  async function verifyAll() {
    await readEntries()
    return { ok: true }
  }

  function snapshotsDirFor(id) {
    const root = path.resolve(dir, 'snapshots')
    const resolved = path.resolve(root, id)
    if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid snapshot dir')
    return resolved
  }

  async function listSnapshots(id) {
    if (!isValidGraphId(id)) return 400
    const sdir = snapshotsDirFor(id)
    let entries
    try {
      entries = await fs.readdir(sdir, { withFileTypes: true })
    } catch (err) {
      if (err.code === 'ENOENT') return []
      throw err
    }
    const items = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const snapId = entry.name.slice(0, -'.json'.length)
      if (!SNAPSHOT_ID_RE.test(snapId)) continue
      try {
        const raw = JSON.parse(await fs.readFile(path.join(sdir, entry.name), 'utf8'))
        if (raw && typeof raw.createdAt === 'string' && validGraph(raw.graph, id)) {
          items.push({
            id: snapId,
            createdAt: raw.createdAt,
            reason: typeof raw.reason === 'string' ? raw.reason : 'manual',
            nodeCount: raw.graph.nodes.length,
            edgeCount: raw.graph.edges.length,
          })
        }
      } catch {
        // Skip unreadable individual snapshot entry without breaking live graph reads
      }
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async function createSnapshot(id, reason = 'manual') {
    if (!isValidGraphId(id)) return 400
    const current = await readOne(id)
    if (!current || typeof current === 'number') return current === null ? 404 : current
    const sdir = snapshotsDirFor(id)
    await fs.mkdir(sdir, { recursive: true, mode: 0o700 })
    const nowMs = Date.now()
    const snapId = `${nowMs}-${randomUUID()}`
    const createdAt = new Date(nowMs).toISOString()
    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 64) : 'manual'
    const payload = JSON.stringify({
      id: snapId,
      createdAt,
      reason: cleanReason,
      revision: current.revision,
      graph: current.graph,
    })
    const target = path.join(sdir, `${snapId}.json`)
    const tmp = path.join(sdir, `.${snapId}.tmp`)
    try {
      await fs.writeFile(tmp, payload, { flag: 'wx', mode: 0o600, flush: true })
      await fs.rename(tmp, target)
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
    const all = await listSnapshots(id)
    if (Array.isArray(all) && all.length > MAX_SNAPSHOTS_PER_GRAPH) {
      for (const old of all.slice(MAX_SNAPSHOTS_PER_GRAPH)) {
        await fs.rm(path.join(sdir, `${old.id}.json`), { force: true }).catch(() => {})
      }
    }
    return { ok: true, id: snapId, createdAt, reason: cleanReason }
  }

  async function readSnapshot(id, snapId) {
    if (!isValidGraphId(id) || typeof snapId !== 'string' || !SNAPSHOT_ID_RE.test(snapId)) return 400
    const sdir = snapshotsDirFor(id)
    let raw
    try {
      raw = await fs.readFile(path.join(sdir, `${snapId}.json`), 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') return 404
      throw err
    }
    const parsed = JSON.parse(raw)
    if (!record(parsed) || !validGraph(parsed.graph, id)) return 503
    return {
      id: snapId,
      createdAt: parsed.createdAt,
      reason: typeof parsed.reason === 'string' ? parsed.reason : 'manual',
      graph: parsed.graph,
    }
  }

  async function performReset() {
    const loaded = await readEntries()
    for (const { id } of loaded) {
      await fs.rm(filePathFor(id), { force: true })
    }
    await fs.rm(path.join(dir, 'snapshots'), { recursive: true, force: true })
    seenIds.clear()
    return { ok: true }
  }

  function enqueue(fn) {
    const result = queue.then(fn)
    queue = result.catch(() => {})
    return result
  }

  return {
    list,
    read: readOne,
    verify: () => enqueue(verifyAll),
    write: (id, body) => enqueue(() => commitWrite(id, body)),
    remove: (id, body) => enqueue(() => commitRemove(id, body)),
    listSnapshots,
    readSnapshot,
    createSnapshot: (id, reason) => enqueue(() => createSnapshot(id, reason)),
    reset: () => enqueue(performReset),
  }
}
