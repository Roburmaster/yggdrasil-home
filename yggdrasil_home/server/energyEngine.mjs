import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'

const ENTITY_ID_RE = /^sensor\.[a-z0-9_]{1,128}$/
const MAX_POWER_W = 200_000
const DEFAULT_MAX_GAP_MS = 15 * 60 * 1000 // 15 min outage guard
const MAX_HISTORY_ENTRIES = 45 * 24 // 45 days of hourly peaks
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000 // reject client timestamps > 5 min in the future

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const round6 = value => Math.round(value * 1_000_000) / 1_000_000

export function isValidPowerEntityId(id) {
  return typeof id === 'string' && ENTITY_ID_RE.test(id)
}

export function formatLocalDayKey(ms) {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatLocalHourKey(ms) {
  const d = new Date(ms)
  return `${formatLocalDayKey(ms)}T${String(d.getHours()).padStart(2, '0')}`
}

export function hourStartMs(ms) {
  const d = new Date(ms)
  d.setMinutes(0, 0, 0)
  return d.getTime()
}

export function nextHourBoundaryMs(ms) {
  const start = hourStartMs(ms)
  const next = start + 3_600_000
  return next > ms ? next : ms + 3_600_000
}

export function parseHaPowerWatts(entityState) {
  if (!record(entityState)) return null
  if (entityState.state === 'unavailable' || entityState.state === 'unknown' || entityState.state === '') {
    return null
  }
  const raw = Number.parseFloat(String(entityState.state))
  if (!Number.isFinite(raw)) return null
  const unit = record(entityState.attributes) ? entityState.attributes.unit_of_measurement : undefined
  const watts = unit === 'kW' ? raw * 1000 : unit === 'W' || unit === undefined ? raw : null
  if (watts === null || !Number.isFinite(watts) || watts > MAX_POWER_W) return null
  return Math.max(0, watts)
}

function emptyState() {
  return {
    schemaVersion: 1,
    revision: null,
    updatedAt: null,
    sourceEntityId: '',
    hourKey: null,
    dayKey: null,
    hourlyKwh: 0,
    dailyKwh: 0,
    totalKwh: 0,
    lastPowerW: null,
    lastSampleMs: null,
    sampleCount: 0,
    gapCount: 0,
    hourlyHistory: [],
  }
}

function validHistoryEntry(entry) {
  return (
    record(entry) &&
    Number.isFinite(entry.startMs) &&
    Number.isFinite(entry.endMs) &&
    entry.endMs > entry.startMs &&
    Number.isFinite(entry.kwh) &&
    entry.kwh >= 0
  )
}

function validateEnergyState(state) {
  if (!record(state)) return false
  if (state.schemaVersion !== 1) return false
  if (typeof state.revision !== 'string' || !state.revision) return false
  if (typeof state.updatedAt !== 'string' || !state.updatedAt) return false
  if (state.sourceEntityId !== '' && !isValidPowerEntityId(state.sourceEntityId)) return false
  if (state.hourKey !== null && typeof state.hourKey !== 'string') return false
  if (state.dayKey !== null && typeof state.dayKey !== 'string') return false
  if (!Number.isFinite(state.hourlyKwh) || state.hourlyKwh < 0) return false
  if (!Number.isFinite(state.dailyKwh) || state.dailyKwh < 0) return false
  if (!Number.isFinite(state.totalKwh) || state.totalKwh < 0) return false
  if (state.lastPowerW !== null && (!Number.isFinite(state.lastPowerW) || state.lastPowerW < 0)) return false
  if (state.lastSampleMs !== null && !Number.isFinite(state.lastSampleMs)) return false
  if (!Number.isInteger(state.sampleCount) || state.sampleCount < 0) return false
  if (!Number.isInteger(state.gapCount) || state.gapCount < 0) return false
  if (!Array.isArray(state.hourlyHistory) || !state.hourlyHistory.every(validHistoryEntry)) return false
  return true
}

function appendHourHistory(history, startMs, endMs, kwh) {
  const cleanKwh = round6(Math.max(0, kwh))
  if (cleanKwh <= 0 || endMs <= startMs) return history
  const next = history.slice()
  const existingIdx = next.findIndex(item => item.startMs === startMs)
  if (existingIdx >= 0) {
    next[existingIdx] = {
      startMs,
      endMs,
      kwh: round6(Math.max(next[existingIdx].kwh, cleanKwh)),
    }
  } else {
    next.push({ startMs, endMs, kwh: cleanKwh })
  }
  next.sort((a, b) => a.startMs - b.startMs)
  if (next.length > MAX_HISTORY_ENTRIES) {
    return next.slice(next.length - MAX_HISTORY_ENTRIES)
  }
  return next
}

/**
 * Pure Left Riemann-sum integration step.
 * Splits intervals across exact local clock-hour (XX:00) and day (00:00) boundaries,
 * archives completed clock hours, and guards against outage gaps & backwards clocks.
 */
export function integrateLeftRiemann(prevState, { entityId, powerW, timestampMs, maxGapMs = DEFAULT_MAX_GAP_MS }) {
  if (!isValidPowerEntityId(entityId)) {
    return { ok: false, status: 400 }
  }
  if (!Number.isFinite(powerW) || powerW > MAX_POWER_W) {
    return { ok: false, status: 400 }
  }
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return { ok: false, status: 400 }
  }

  const clampedPowerW = Math.max(0, powerW)
  const ts = Math.trunc(timestampMs)
  const switchedEntity = prevState.sourceEntityId !== '' && prevState.sourceEntityId !== entityId

  const state = switchedEntity
    ? {
        ...emptyState(),
        revision: prevState.revision,
        updatedAt: prevState.updatedAt,
        sourceEntityId: entityId,
      }
    : {
        ...prevState,
        sourceEntityId: entityId,
        hourlyHistory: prevState.hourlyHistory.slice(),
      }

  const targetHourKey = formatLocalHourKey(ts)
  const targetDayKey = formatLocalDayKey(ts)

  // First sample (or after entity switch / reset)
  if (state.lastSampleMs === null || state.lastPowerW === null) {
    state.hourKey = targetHourKey
    state.dayKey = targetDayKey
    state.lastPowerW = clampedPowerW
    state.lastSampleMs = ts
    state.sampleCount += 1
    return { ok: true, state, rolledOver: switchedEntity || prevState.sampleCount === 0, ignored: false }
  }

  const dt = ts - state.lastSampleMs
  if (dt < 0) {
    // Out-of-order or backwards clock jump: ignore safely without corrupting counters
    return { ok: true, state: prevState, rolledOver: false, ignored: true }
  }

  let rolledOver = false

  if (dt === 0) {
    state.lastPowerW = clampedPowerW
    state.sampleCount += 1
    return { ok: true, state, rolledOver: false, ignored: false }
  }

  if (dt > maxGapMs) {
    // Outage gap: do not extrapolate stale wattage across downtime
    state.gapCount += 1
    if (state.hourKey !== targetHourKey) {
      const prevStart = hourStartMs(state.lastSampleMs)
      const prevEnd = nextHourBoundaryMs(state.lastSampleMs)
      state.hourlyHistory = appendHourHistory(state.hourlyHistory, prevStart, prevEnd, state.hourlyKwh)
      state.hourlyKwh = 0
      state.hourKey = targetHourKey
      rolledOver = true
    }
    if (state.dayKey !== targetDayKey) {
      state.dailyKwh = 0
      state.dayKey = targetDayKey
      rolledOver = true
    }
    state.lastPowerW = clampedPowerW
    state.lastSampleMs = ts
    state.sampleCount += 1
    return { ok: true, state, rolledOver, ignored: false }
  }

  // Normal Left Riemann integration across [lastSampleMs, ts] using left endpoint lastPowerW
  const leftPowerW = state.lastPowerW
  let cursor = state.lastSampleMs
  while (cursor < ts) {
    const boundary = nextHourBoundaryMs(cursor)
    const segEnd = Math.min(ts, boundary)
    const segMs = segEnd - cursor
    if (segMs > 0 && leftPowerW > 0) {
      const dKwh = (leftPowerW / 1000) * (segMs / 3_600_000)
      state.hourlyKwh = round6(state.hourlyKwh + dKwh)
      state.dailyKwh = round6(state.dailyKwh + dKwh)
      state.totalKwh = round6(state.totalKwh + dKwh)
    }
    if (segEnd === boundary) {
      const completedStart = hourStartMs(cursor)
      state.hourlyHistory = appendHourHistory(state.hourlyHistory, completedStart, boundary, state.hourlyKwh)
      state.hourlyKwh = 0
      state.hourKey = formatLocalHourKey(boundary)
      const boundaryDayKey = formatLocalDayKey(boundary)
      if (boundaryDayKey !== state.dayKey) {
        state.dailyKwh = 0
        state.dayKey = boundaryDayKey
      }
      rolledOver = true
    }
    cursor = segEnd
  }

  state.hourKey = targetHourKey
  state.dayKey = targetDayKey
  state.lastPowerW = clampedPowerW
  state.lastSampleMs = ts
  state.sampleCount += 1
  return { ok: true, state, rolledOver, ignored: false }
}

/**
 * Atomic, revisioned single-writer persistence for the built-in hybrid energy engine.
 * Mirrors server/storage.mjs invariants: fail-closed on corrupt or unexpectedly missing files.
 */
export function createEnergyEngine(file, options = {}) {
  const persistIntervalMs = options.persistIntervalMs ?? 30_000
  const maxGapMs = options.maxGapMs ?? DEFAULT_MAX_GAP_MS
  const nowFn = options.now ?? (() => Date.now())

  let queue = Promise.resolve()
  let seenFile = false
  let memState = null
  let lastPersistedRevision = null
  let lastPersistAt = 0
  let dirty = false

  async function readFromDisk() {
    let contents
    try {
      contents = await fs.readFile(file, 'utf8')
    } catch (error) {
      if (!seenFile && error.code === 'ENOENT') return emptyState()
      throw error
    }
    seenFile = true
    const parsed = JSON.parse(contents)
    if (!validateEnergyState(parsed)) {
      throw new Error('Invalid stored energy state')
    }
    return parsed
  }

  async function persistAtomic(state) {
    const next = {
      ...state,
      schemaVersion: 1,
      revision: randomUUID(),
      updatedAt: new Date(nowFn()).toISOString(),
    }
    const serialized = JSON.stringify(next)
    const tmp = `${file}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(tmp, serialized, { flag: 'wx', mode: 0o600, flush: true })
      await fs.rename(tmp, file)
      seenFile = true
      memState = next
      lastPersistedRevision = next.revision
      lastPersistAt = nowFn()
      dirty = false
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {})
    }
    return next
  }

  async function getCurrentState() {
    const disk = await readFromDisk()
    if (dirty && memState && disk.revision === lastPersistedRevision) {
      return memState
    }
    memState = disk
    lastPersistedRevision = disk.revision
    dirty = false
    return disk
  }

  async function read() {
    const state = await getCurrentState()
    return {
      ...state,
      hourlyHistory: state.hourlyHistory.slice(),
    }
  }

  async function commitSample(payload, { forcePersist = false } = {}) {
    if (!record(payload)) return 400
    const { entityId, powerW } = payload
    const serverNow = nowFn()
    const rawTs = payload.timestampMs ?? serverNow
    if (!Number.isFinite(rawTs) || rawTs > serverNow + MAX_CLOCK_SKEW_MS) return 400

    const current = await getCurrentState()
    const integrated = integrateLeftRiemann(current, {
      entityId,
      powerW,
      timestampMs: rawTs,
      maxGapMs,
    })
    if (!integrated.ok) return integrated.status
    if (integrated.ignored) {
      return { ok: true, ignored: true, state: current }
    }

    const shouldPersist =
      forcePersist ||
      persistIntervalMs <= 0 ||
      integrated.rolledOver ||
      !lastPersistedRevision ||
      serverNow - lastPersistAt >= persistIntervalMs

    if (shouldPersist) {
      const saved = await persistAtomic(integrated.state)
      return { ok: true, ignored: false, persisted: true, state: saved }
    }

    memState = {
      ...integrated.state,
      updatedAt: new Date(serverNow).toISOString(),
    }
    dirty = true
    return { ok: true, ignored: false, persisted: false, state: memState }
  }

  async function commitConfigure(body) {
    if (!record(body)) return 400
    if (!Object.hasOwn(body, 'revision') || (body.revision !== null && typeof body.revision !== 'string')) {
      return 428
    }
    if (!Object.hasOwn(body, 'sourceEntityId') || (body.sourceEntityId !== '' && !isValidPowerEntityId(body.sourceEntityId))) {
      return 400
    }

    const current = await getCurrentState()
    if (body.revision !== (current.revision ?? null)) return 409

    const switched = current.sourceEntityId !== '' && body.sourceEntityId !== '' && current.sourceEntityId !== body.sourceEntityId
    const next = switched
      ? { ...emptyState(), sourceEntityId: body.sourceEntityId }
      : { ...current, sourceEntityId: body.sourceEntityId }

    const saved = await persistAtomic(next)
    return { ok: true, revision: saved.revision, updatedAt: saved.updatedAt, state: saved }
  }

  async function commitFlush() {
    if (!dirty || !memState) return { ok: true, flushed: false }
    const disk = await readFromDisk()
    if (disk.revision !== lastPersistedRevision) {
      throw new Error('Energy state modified externally')
    }
    const saved = await persistAtomic(memState)
    return { ok: true, flushed: true, state: saved }
  }

  async function performVerify() {
    await readFromDisk()
    return { ok: true }
  }

  async function performReset() {
    await readFromDisk()
    await fs.rm(file, { force: true })
    seenFile = false
    memState = null
    lastPersistedRevision = null
    lastPersistAt = 0
    dirty = false
    return { ok: true }
  }

  function enqueue(fn) {
    const result = queue.then(fn)
    queue = result.catch(() => {})
    return result
  }

  return {
    read: () => enqueue(read),
    verify: () => enqueue(performVerify),
    recordSample: (payload, opts) => enqueue(() => commitSample(payload, opts)),
    configure: body => enqueue(() => commitConfigure(body)),
    flush: () => enqueue(commitFlush),
    reset: () => enqueue(performReset),
  }
}

/**
 * Background HA WebSocket collector for HAOS / server-managed mode.
 * Read-only subscriber (get_states + state_changed): never calls HA control services.
 */
export function createHaEnergyCollector({
  getUpstreamConfig,
  storage,
  energyEngine,
  tickIntervalMs = 30_000,
  reconnectBaseMs = 2_000,
  maxReconnectMs = 30_000,
  logger = console,
  history,
}) {
  let running = false
  let connected = false
  let ws = null
  let reconnectTimer = null
  let tickTimer = null
  let reconnectAttempt = 0
  let nextMsgId = 1
  let pendingStatesReqId = null
  let sourceEntityId = ''
  let energyId = ''
  let energyUnit
  let recorderRequest
  let lastRequest = 0

  function refreshRecorder() {
    if (!history || !connected || !energyId || !['Wh','kWh'].includes(energyUnit)) return
    const now = Date.now()
    if (now - lastRequest < 15 * 60_000) return
    const start = Math.floor(now / 3600000) * 3600000 - (lastRequest ? 49 : 769) * 3600000
    lastRequest = now
    recorderRequest = { id: nextMsgId++, entity: energyId, unit: energyUnit }
    send({ id: recorderRequest.id, type: 'recorder/statistics_during_period',
      start_time: new Date(start).toISOString(), end_time: new Date(now).toISOString(),
      statistic_ids: [energyId], period: 'hour', types: ['change','sum'] })
  }

  function observeBackup(state) {
    if (state?.entity_id !== 'event.backup_automatic_backup') return
    const type = state.attributes?.event_type
    if (type === 'completed' || type === 'failed') history?.event('backup_' + type)
  }

  let lastKnownPowerW = null
  let lastKnownTsMs = null

  function clearTimers() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = null
    }
  }

  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
    }
  }

  function requestInitialStates() {
    if (!connected || (!sourceEntityId && !energyId)) return
    pendingStatesReqId = nextMsgId++
    send({ id: pendingStatesReqId, type: 'get_states' })
  }

  async function handlePowerEntityState(entityState) {
    if (!sourceEntityId || entityState?.entity_id !== sourceEntityId) return
    const watts = parseHaPowerWatts(entityState)
    if (watts === null) { history?.interrupt(); lastKnownPowerW = null; return }
    const parsedTs = Date.parse(entityState.last_updated ?? '')
    const now = Date.now()
    const ts = Number.isFinite(parsedTs) && parsedTs <= now + 60_000 && parsedTs >= now - 60_000 ? parsedTs : now
    if (Number.isFinite(parsedTs)) history?.sample(sourceEntityId, watts, parsedTs)
    else history?.interrupt()
    lastKnownPowerW = watts
    lastKnownTsMs = ts
    try {
      await energyEngine.recordSample({ entityId: sourceEntityId, powerW: watts, timestampMs: ts })
    } catch (error) {
      logger.error('[Yggdrasil Energy] Failed to record sample:', error.code ?? error.message)
    }
  }

  function scheduleReconnect() {
    if (!running || reconnectTimer) return
    const delay = Math.min(maxReconnectMs, reconnectBaseMs * Math.pow(2, reconnectAttempt))
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, delay)
    reconnectTimer.unref?.()
  }

  function connect() {
    if (!running) return
    const upstream = getUpstreamConfig()
    if (!upstream) return

    try {
      ws = new WebSocket(upstream.wsUrl)
    } catch {
      scheduleReconnect()
      return
    }

    ws.on('message', data => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return
      }

      if (msg.type === 'auth_required') {
        send({ type: 'auth', access_token: upstream.token })
        return
      }

      if (msg.type === 'auth_ok') {
        connected = true
        history?.event("connected")
        lastRequest = 0
        reconnectAttempt = 0
        const subId = nextMsgId++
        send({ id: subId, type: 'subscribe_events', event_type: 'state_changed' })
        requestInitialStates()
        return
      }

      if (msg.type === 'auth_invalid') {
        logger.error('[Yggdrasil Energy] HA upstream authentication failed')
        ws?.close()
        return
      }

      if (msg.type === 'result' && recorderRequest && msg.id === recorderRequest.id) {
        const { entity, unit } = recorderRequest
        recorderRequest = undefined
        if (entity === energyId && msg.success && Array.isArray(msg.result?.[entity])) {
          history?.recorder(entity, unit, msg.result[entity])
        } else history?.event('recorder_error')
        return
      }
      if (msg.type === 'result' && msg.id === pendingStatesReqId && Array.isArray(msg.result)) {
        pendingStatesReqId = null
        energyUnit = msg.result.find(item => item?.entity_id === energyId)?.attributes?.unit_of_measurement
        refreshRecorder()
        const found = msg.result.find(item => item?.entity_id === sourceEntityId)
        if (found) void handlePowerEntityState(found)
        return
      }

      if (msg.type === 'event' && msg.event?.event_type === 'state_changed') {
        const nextState = msg.event?.data?.new_state
        observeBackup(nextState)
        if (nextState?.entity_id === energyId) {
          energyUnit = nextState.attributes?.unit_of_measurement
          refreshRecorder()
        }
        if (!nextState && msg.event?.data?.entity_id === sourceEntityId) history?.interrupt()
        if (nextState?.entity_id === sourceEntityId) {
          void handlePowerEntityState(nextState)
        }
      }
    })

    ws.on('close', () => {
      history?.interrupt()
      history?.event('disconnected')
      lastKnownPowerW = null
      connected = false
      ws = null
      scheduleReconnect()
    })

    ws.on('error', () => {
      // Handled via close event
    })
  }

  async function loadBindingsFromStorage() {
    try {
      const state = await storage.read()
      syncBindings(state.bindings)
    } catch {
      sourceEntityId = ''
    }
  }

  async function start() {
    if (running) return
    if (!getUpstreamConfig()) return
    running = true
    await loadBindingsFromStorage()
    connect()
    tickTimer = setInterval(() => {
      refreshRecorder()
      if (!connected || !sourceEntityId || lastKnownPowerW === null || lastKnownTsMs === null) return
      const now = Date.now()
      // Only synthesize a hold sample when a clock-hour boundary rolled over while power stayed flat
      if (formatLocalHourKey(now) !== formatLocalHourKey(lastKnownTsMs)) {
        lastKnownTsMs = now
        void energyEngine
          .recordSample({ entityId: sourceEntityId, powerW: lastKnownPowerW, timestampMs: now }, { forcePersist: true })
          .catch(error => logger.error('[Yggdrasil Energy] Boundary tick failed:', error.code ?? error.message))
      }
    }, tickIntervalMs)
    tickTimer.unref?.()
  }

  function syncBindings(bindings) {
    const raw = typeof bindings?.totalPower === 'string' ? bindings.totalPower.trim() : ''
    const nextEntity = isValidPowerEntityId(raw) ? raw : ''
    const rawEnergy = typeof bindings?.totalEnergyKwh === 'string' ? bindings.totalEnergyKwh.trim() : ''
    const nextEnergy = isValidPowerEntityId(rawEnergy) ? rawEnergy : ''
    if (nextEntity === sourceEntityId && nextEnergy === energyId) return
    history?.interrupt()
    energyId = nextEnergy
    energyUnit = undefined
    recorderRequest = undefined
    lastRequest = 0
    sourceEntityId = nextEntity
    lastKnownPowerW = null
    lastKnownTsMs = null
    if (connected && (sourceEntityId || energyId)) {
      requestInitialStates()
    }
  }

  async function stop() {
    running = false
    connected = false
    clearTimers()
    if (ws) {
      try {
        ws.close()
      } catch {
        // ignore
      }
      ws = null
    }
    await energyEngine.flush().catch(() => {})
  }

  function status() {
    const hasUpstream = Boolean(getUpstreamConfig())
    return {
      collectorMode: hasUpstream ? 'server_ha' : 'client_push',
      connected: hasUpstream ? connected : false,
      configuredEntityId: sourceEntityId,
    }
  }

  return {
    start,
    stop,
    syncBindings,
    status,
  }
}
