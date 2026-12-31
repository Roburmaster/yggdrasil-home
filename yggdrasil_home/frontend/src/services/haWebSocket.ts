import { parseForecast, type ForecastKind, type ForecastPoint } from '../utils/showcase'
import { clock, monthSlots } from '../utils/energyAudit.mjs'
import { statisticsPoints, type StatisticsRow } from '../utils/sensors'
import { checkTabletSession, sessionProtocol } from './serverSync'
import type {
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HABackupAgent,
  HABackupConfig,
  HABackupConfigUpdate,
  HABackupInfoResponse,
  HAEntityState,
  HALogbookEvent,
  HistoryPoint,
  HourlyStatEntry,
} from '../types/ha'
import type {
  HAAreaRegistryEntry,
  HADeviceRegistryEntry,
  HAEntityRegistryEntry,
  HAFloorRegistryEntry,
  HAStructureSnapshot,
} from '../utils/haFloorplanImport'
import type { RatatoskDevice, ZhaDevice, ZhaPermitEvent } from '../ratatosk/types'

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
}

export interface HAWebSocketCallbacks {
  onStatusChange: (status: 'connecting' | 'authenticating' | 'connected' | 'disconnected' | 'error', error?: string) => void
  onInitialStates: (states: Record<string, HAEntityState>, haVersion: string) => void
  onStateChanged: (entityId: string, newState: HAEntityState | null) => void
  /** The page slept, and its newest states have just been delivered. What happened in between was skipped. */
  onCaughtUp?: () => void
}

// A page that was awake checks the time every second. Browsers may slow a hidden page down to once a minute.
const SLEPT_MS = 5000
const QUIET_MS = 3000
const PROMPT_MS = 500
const MAX_MARKERS = 10

export function buildWebSocketUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (!trimmed) {
    throw new Error('Home Assistant-adresse mangler.')
  }
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) {
    if (trimmed.endsWith('/api/websocket') || trimmed.endsWith('/api/ha-ws')) return trimmed
    return `${trimmed}/api/websocket`
  }
  if (trimmed.startsWith('https://')) {
    return `wss://${trimmed.slice('https://'.length)}/api/websocket`
  }
  if (trimmed.startsWith('http://')) {
    return `ws://${trimmed.slice('http://'.length)}/api/websocket`
  }
  return `ws://${trimmed}/api/websocket`
}

export class HAWebSocketClient {
  private ws: WebSocket | null = null
  private msgId = 1
  private pending = new Map<number, PendingRequest>()
  private subscriptions = new Map<number, (event: unknown) => void>()
  private subscriptionId: number | null = null
  private reconnectTimer: number | null = null
  private pingTimer: number | null = null
  private wakeTimer: number | null = null
  private lastTick = 0
  private lastEvent = 0
  /** Newest state per entity while old messages from a sleep are read. Null when the page is up to date. */
  private held: Map<string, HAEntityState | null> | null = null
  private marker = 0
  private markerSent = 0
  private markers = 0
  private reconnectAttempts = 0
  private intentionallyClosed = false
  private haVersion = ''
  private url: string
  private token: string
  private isBridge: boolean
  private callbacks: HAWebSocketCallbacks

  constructor(url: string, token: string, callbacks: HAWebSocketCallbacks, isBridge = false) {
    this.url = url
    this.token = token.trim()
    this.isBridge = isBridge
    this.callbacks = callbacks
  }

  connect() {
    this.intentionallyClosed = false
    this.clearTimers()

    let wsUrl: string
    try {
      wsUrl = buildWebSocketUrl(this.url)
    } catch (err) {
      this.callbacks.onStatusChange('error', err instanceof Error ? err.message : 'Ugyldig adresse')
      return
    }

    if (!this.isBridge && !this.token) {
      this.callbacks.onStatusChange('error', 'Long-Lived Access Token mangler.')
      return
    }

    this.callbacks.onStatusChange('connecting')

    try {
      this.ws = new WebSocket(wsUrl, this.isBridge ? sessionProtocol() : undefined)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kunne ikke åpne WebSocket-tilkobling.'
      this.callbacks.onStatusChange('error', msg)
      this.scheduleReconnect()
      return
    }

    this.ws.onopen = () => {
      // HA sender auth_required automatisk ved tilkobling
    }

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data))
        this.handleMessage(msg)
      } catch {
        // Ignorer uleselig ramme
      }
    }

    this.ws.onerror = () => {
      const hint = this.url.includes(':8123')
        ? ' Port :8123 svarte ikke — prøv uten port (http://homeassistant.local eller lokal IP-adresse).'
        : ' Kunne ikke nå Home Assistant over lokalt nettverk. Sjekk URL (f.eks. http://homeassistant.local eller IP-adresse).'
      this.callbacks.onStatusChange('error', `WebSocket-feil mot ${this.isBridge ? 'HAOS' : wsUrl}.${hint}`)
    }

    this.ws.onclose = () => {
      this.clearPing()
      this.rejectAllPending(new Error('WebSocket lukket'))
      if (!this.intentionallyClosed) {
        if (this.isBridge) void checkTabletSession()
        this.scheduleReconnect()
      } else {
        this.callbacks.onStatusChange('disconnected')
      }
    }
  }

  disconnect() {
    this.intentionallyClosed = true
    this.clearTimers()
    if (this.ws) {
      this.ws.onclose = null
      this.ws.onerror = null
      this.ws.close()
      this.ws = null
    }
    this.rejectAllPending(new Error('Frakoblet'))
    this.callbacks.onStatusChange('disconnected')
  }

  /**
   * Messages pile up while a dark tablet sleeps, and arrive all at once when it wakes. Showing each of
   * them would play the readings back one by one. The answer to a ping comes after all of them, so only
   * the newest state of each entity is kept until then.
   */
  private checkSleep() {
    const now = Date.now()
    const slept = this.lastTick > 0 && now - this.lastTick > SLEPT_MS
    this.lastTick = now
    if (slept && this.ws?.readyState === WebSocket.OPEN) {
      this.held ??= new Map()
      this.lastEvent = now
      this.markers = 0
      this.sendMarker()
    } else if (this.held && now - this.lastEvent > QUIET_MS) {
      this.catchUp()
    }
  }

  private sendMarker() {
    this.marker = this.msgId++
    this.markerSent = Date.now()
    this.markers++
    this.ws?.send(JSON.stringify({ id: this.marker, type: 'ping' }))
  }

  private catchUp() {
    const held = this.held
    if (!held) return
    this.held = null
    // Delivered in one go, so the page draws once.
    for (const [entityId, state] of held) this.callbacks.onStateChanged(entityId, state)
    this.callbacks.onCaughtUp?.()
  }

  private clearPing() {
    if (this.wakeTimer !== null) {
      window.clearInterval(this.wakeTimer)
      this.wakeTimer = null
    }
    this.lastTick = 0
    this.held = null
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer)
      this.pingTimer = null
    }
  }

  private clearTimers() {
    this.clearPing()
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private scheduleReconnect() {
    if (this.intentionallyClosed) return
    const delayMs = Math.min(30000, 2000 * Math.pow(1.6, this.reconnectAttempts))
    this.reconnectAttempts += 1
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.intentionallyClosed) {
        this.connect()
      }
    }, delayMs)
  }

  private rejectAllPending(err: Error) {
    // Subscriptions die with the socket; callers subscribe again after reconnecting.
    this.subscriptions.clear()
    for (const req of this.pending.values()) {
      req.reject(err)
    }
    this.pending.clear()
  }

  private handleMessage(msg: Record<string, unknown>) {
    const type = msg.type as string

    if (type === 'auth_required') {
      this.callbacks.onStatusChange('authenticating')
      this.ws?.send(JSON.stringify({ type: 'auth', access_token: this.token }))
      return
    }

    if (type === 'auth_invalid') {
      this.intentionallyClosed = true
      this.callbacks.onStatusChange(
        'error',
        `Autentisering avvist av Home Assistant: ${String(msg.message ?? 'Ugyldig token')}`
      )
      this.ws?.close()
      return
    }

    if (type === 'auth_ok') {
      this.haVersion = String(msg.ha_version ?? '')
      this.reconnectAttempts = 0
      this.callbacks.onStatusChange('connected')
      this.startPing()
      void this.bootstrapSession()
      return
    }

    if (type === 'pong') {
      if (this.held && msg.id === this.marker) {
        // A slow answer means that more has piled up behind it. Ask again until the answer is prompt.
        if (Date.now() - this.markerSent > PROMPT_MS && this.markers < MAX_MARKERS) this.sendMarker()
        else this.catchUp()
      }
      return
    }

    if (type === 'event' && msg.id === this.subscriptionId) {
      const eventObj = msg.event as { data?: { entity_id?: string; new_state?: HAEntityState | null } } | undefined
      const entityId = eventObj?.data?.entity_id
      const newState = eventObj?.data?.new_state
      if (entityId && newState !== undefined) {
        // The first old message can come before the timer.
        this.checkSleep()
        if (this.held) {
          this.lastEvent = Date.now()
          this.held.set(entityId, newState)
        } else this.callbacks.onStateChanged(entityId, newState)
      }
      return
    }

    if (type === 'event' && typeof msg.id === 'number') {
      this.subscriptions.get(msg.id)?.(msg.event)
      return
    }

    if (type === 'result' && typeof msg.id === 'number') {
      const req = this.pending.get(msg.id)
      if (!req) return
      this.pending.delete(msg.id)
      if (msg.success) {
        req.resolve(msg.result)
      } else {
        const errObj = msg.error as { message?: string; code?: string } | undefined
        req.reject(new Error(errObj?.message ?? errObj?.code ?? 'HA-kommando feilet'))
      }
    }
  }

  private startPing() {
    this.clearPing()
    this.lastTick = Date.now()
    this.wakeTimer = window.setInterval(() => this.checkSleep(), 1000)
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const id = this.msgId++
        this.ws.send(JSON.stringify({ id, type: 'ping' }))
      }
    }, 30000)
  }

  sendCommand<T = unknown>(payload: Record<string, unknown>): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Ikke tilkoblet Home Assistant'))
        return
      }
      const id = this.msgId++
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      })
      this.ws.send(JSON.stringify({ id, ...payload }))
    })
  }

  /**
   * Starts a Home Assistant subscription command (e.g. subscribe_events, zha/devices/permit).
   * Resolves once HA accepts it, with a function that ends the subscription.
   */
  subscribe(payload: Record<string, unknown>, onEvent: (event: unknown) => void): Promise<() => Promise<void>> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Ikke tilkoblet Home Assistant'))
        return
      }
      const id = this.msgId++
      const ws = this.ws
      this.subscriptions.set(id, onEvent)
      this.pending.set(id, {
        resolve: () => resolve(async () => {
          if (!this.subscriptions.delete(id) || this.ws !== ws) return
          await this.sendCommand({ type: 'unsubscribe_events', subscription: id }).catch(() => undefined)
        }),
        reject: (err) => {
          this.subscriptions.delete(id)
          reject(err)
        },
      })
      ws.send(JSON.stringify({ id, ...payload }))
    })
  }

  private async bootstrapSession() {
    try {
      const states = await this.sendCommand<HAEntityState[]>({ type: 'get_states' })
      const stateMap: Record<string, HAEntityState> = {}
      for (const s of states) {
        stateMap[s.entity_id] = s
      }
      this.callbacks.onInitialStates(stateMap, this.haVersion)

      const subId = this.msgId++
      this.subscriptionId = subId
      await new Promise<void>((resolve, reject) => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
          reject(new Error('WebSocket lukket'))
          return
        }
        this.pending.set(subId, {
          resolve: () => resolve(),
          reject,
        })
        this.ws.send(
          JSON.stringify({
            id: subId,
            type: 'subscribe_events',
            event_type: 'state_changed',
          })
        )
      })
    } catch (err) {
      this.callbacks.onStatusChange(
        'error',
        `Klarte ikke hente tilstander fra HA: ${err instanceof Error ? err.message : 'Ukjent feil'}`
      )
    }
  }

  /**
   * Readings for sensor cards. NaN marks an outage. Longer periods use the recorder's
   * 5-minute averages, with raw history for entities that have no statistics.
   */
  async fetchSensorHistory(entityIds: string[], hoursBack: number): Promise<Record<string, HistoryPoint[]>> {
    const result: Record<string, HistoryPoint[]> = {}
    if (hoursBack >= 24) {
      const raw = await this.sendCommand<Record<string, StatisticsRow[]>>({
        type: 'recorder/statistics_during_period',
        start_time: new Date(Date.now() - hoursBack * 3600 * 1000).toISOString(),
        statistic_ids: entityIds,
        period: '5minute',
        types: ['mean', 'state'],
      }).catch(() => ({} as Record<string, StatisticsRow[]>))
      for (const id of entityIds) {
        const points = statisticsPoints(raw?.[id] ?? [])
        if (points.length) result[id] = points
      }
    }
    const missing = entityIds.filter(id => !result[id])
    return missing.length ? { ...result, ...await this.fetchHistory(missing, hoursBack, true) } : result
  }

  async fetchHistory(entityIds: string[], hoursBack: number, keepGaps = false): Promise<Record<string, HistoryPoint[]>> {
    const end = new Date()
    const start = new Date(end.getTime() - hoursBack * 3600 * 1000)

    const raw = await this.sendCommand<Record<string, Array<Record<string, unknown>>>>({
      type: 'history/history_during_period',
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      entity_ids: entityIds,
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    })

    const parsed: Record<string, HistoryPoint[]> = {}
    for (const entityId of entityIds) {
      const list = raw?.[entityId] ?? []
      const points: HistoryPoint[] = []
      for (const item of list) {
        const stateStr = String(item.s ?? item.state ?? '')
        const val = Number.parseFloat(stateStr)
        if (!Number.isFinite(val) && !keepGaps) continue

        let ts: number
        if (typeof item.lu === 'number') {
          ts = item.lu > 1e12 ? item.lu : item.lu * 1000
        } else if (typeof item.last_updated === 'string') {
          ts = Date.parse(item.last_updated)
        } else if (typeof item.last_changed === 'string') {
          ts = Date.parse(item.last_changed)
        } else {
          continue
        }

        if (Number.isFinite(ts)) {
          points.push({ ts, value: val })
        }
      }
      parsed[entityId] = points
    }
    return parsed
  }

  async fetchMonthlyHourlyEnergy(statisticId: string, wattHours = false, range?: { from: number; until: number }): Promise<HourlyStatEntry[]> {
    const now = new Date()
    const monthStart = range?.from ?? [...monthSlots(clock.format(now).slice(0, 7)).keys()][0]

    const raw = await this.sendCommand<Record<string, Array<Record<string, unknown>>>>({
      type: 'recorder/statistics_during_period',
      start_time: new Date(monthStart - 3600000).toISOString(),
      end_time: new Date(Math.min(range?.until ?? Infinity, now.getTime())).toISOString(),
      statistic_ids: [statisticId],
      period: 'hour',
      types: ['change', 'sum', 'state'],
    })

    const rows = raw?.[statisticId] ?? []
    const entries: HourlyStatEntry[] = []
    let prevSum: number | null = null
    let prevEnd = NaN

    for (const row of rows) {
      const rawStart = row.start
      const rawEnd = row.end
      const startMs =
        typeof rawStart === 'number'
          ? rawStart > 1e12
            ? rawStart
            : rawStart * 1000
          : typeof rawStart === 'string'
            ? Date.parse(rawStart)
            : NaN
      const endMs =
        typeof rawEnd === 'number'
          ? rawEnd > 1e12
            ? rawEnd
            : rawEnd * 1000
          : typeof rawEnd === 'string'
            ? Date.parse(rawEnd)
            : startMs + 3600 * 1000

      if (!Number.isFinite(startMs)) continue

      let kwh: number | null = null
      if (typeof row.change === 'number' && Number.isFinite(row.change)) {
        kwh = row.change
      } else if (typeof row.sum === 'number' && Number.isFinite(row.sum)) {
        if (prevSum !== null && prevEnd === startMs) {
          kwh = row.sum - prevSum
        }
      }

      prevEnd = endMs
      prevSum = null
      if (typeof row.sum === 'number' && Number.isFinite(row.sum)) {
        prevSum = row.sum
      }

      if (wattHours && kwh !== null) kwh /= 1000
      if (kwh !== null && kwh >= 0 && startMs >= monthStart && endMs <= (range?.until ?? Infinity)) {
        entries.push({ startMs, endMs, kwh })
      }
    }

    return entries
  }

  async callService(
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId?: string
  ): Promise<void> {
    await this.sendCommand({
      type: 'call_service',
      domain,
      service,
      service_data: serviceData,
      ...(targetEntityId ? { target: { entity_id: targetEntityId } } : {}),
    })
  }

  async fetchHaStructure(): Promise<HAStructureSnapshot> {
    const safeList = async <T,>(type: string): Promise<T[]> => {
      try {
        const res = await this.sendCommand<T[]>({ type })
        return Array.isArray(res) ? res : []
      } catch {
        return []
      }
    }

    const [floors, areas, devices, entities] = await Promise.all([
      safeList<HAFloorRegistryEntry>('config/floor_registry/list'),
      safeList<HAAreaRegistryEntry>('config/area_registry/list'),
      safeList<HADeviceRegistryEntry>('config/device_registry/list'),
      safeList<HAEntityRegistryEntry>('config/entity_registry/list'),
    ])

    return { floors, areas, devices, entities }
  }

  // ---------- Ratatosk (device discovery, ZHA network map, pairing) ----------

  async listDeviceRegistry(): Promise<RatatoskDevice[]> {
    const res = await this.sendCommand<RatatoskDevice[]>({ type: 'config/device_registry/list' })
    return Array.isArray(res) ? res : []
  }

  async listAreaRegistry(): Promise<HAAreaRegistryEntry[]> {
    const res = await this.sendCommand<HAAreaRegistryEntry[]>({ type: 'config/area_registry/list' })
    return Array.isArray(res) ? res : []
  }

  async listEntityRegistry(): Promise<HAEntityRegistryEntry[]> {
    const res = await this.sendCommand<HAEntityRegistryEntry[]>({ type: 'config/entity_registry/list' })
    return Array.isArray(res) ? res : []
  }

  async watchRegistries(onChange: () => void): Promise<() => Promise<void>> {
    const results = await Promise.allSettled(
      ['device_registry_updated', 'entity_registry_updated', 'area_registry_updated'].map(event_type =>
        this.subscribe({ type: 'subscribe_events', event_type }, () => onChange())
      )
    )
    const stops = results.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []))
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) {
      await Promise.all(stops.map(stop => stop()))
      throw failed.reason
    }
    return async () => {
      await Promise.all(stops.map(stop => stop()))
    }
  }

  async updateDeviceRegistry(deviceId: string, update: { name_by_user?: string | null; area_id?: string | null }) {
    await this.sendCommand({ type: 'config/device_registry/update', device_id: deviceId, ...update })
  }

  async fetchZhaDevices(): Promise<ZhaDevice[]> {
    const res = await this.sendCommand<ZhaDevice[]>({ type: 'zha/devices' })
    return Array.isArray(res) ? res : []
  }

  async updateZhaTopology(): Promise<void> {
    await this.sendCommand({ type: 'zha/topology/update' })
  }

  subscribeForecast(entityId: string, kind: ForecastKind, onForecast: (points: ForecastPoint[]) => void) {
    return this.subscribe(
      { type: 'weather/subscribe_forecast', entity_id: entityId, forecast_type: kind },
      event => onForecast(parseForecast(event))
    )
  }

  permitZhaJoin(duration: number, ieee: string | undefined, onEvent: (event: ZhaPermitEvent) => void) {
    return this.subscribe(
      { type: 'zha/devices/permit', duration, ...(ieee ? { ieee } : {}) },
      event => onEvent((event ?? {}) as ZhaPermitEvent)
    )
  }

  async fetchAutomationTraces(itemId?: string): Promise<HAAutomationTraceSummary[]> {
    const payload: Record<string, unknown> = {
      type: 'trace/list',
      domain: 'automation',
      ...(itemId ? { item_id: itemId } : {}),
    }
    const res = await this.sendCommand<HAAutomationTraceSummary[]>(payload)
    return Array.isArray(res) ? res : []
  }

  async fetchAutomationTraceDetail(itemId: string, runId: string): Promise<HAAutomationTraceDetail | null> {
    const res = await this.sendCommand<HAAutomationTraceDetail>({
      type: 'trace/get',
      domain: 'automation',
      item_id: itemId,
      run_id: runId,
    })
    return res && typeof res === 'object' ? res : null
  }

  async fetchBackupConfig(): Promise<HABackupConfig> {
    const res = await this.sendCommand<{ config: HABackupConfig }>({ type: 'backup/config/info' })
    return res.config
  }

  async updateBackupConfig(update: HABackupConfigUpdate): Promise<void> {
    await this.sendCommand({ type: 'backup/config/update', ...update })
  }

  async fetchBackupAgents(): Promise<HABackupAgent[]> {
    const res = await this.sendCommand<{ agents?: HABackupAgent[] }>({ type: 'backup/agents/info' })
    return Array.isArray(res?.agents) ? res.agents : []
  }

  async fetchBackupInfo(): Promise<HABackupInfoResponse> {
    return this.sendCommand<HABackupInfoResponse>({ type: 'backup/info' })
  }

  async triggerAutomaticBackup(): Promise<void> {
    try {
      await this.sendCommand({ type: 'backup/generate_with_automatic_settings' })
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : ''
      if (msg.includes('unknown command') || msg.includes('unknown_command')) {
        await this.callService('backup', 'create_automatic', {})
        return
      }
      throw err
    }
  }

  async deleteBackup(backupId: string): Promise<void> {
    await this.sendCommand({ type: 'backup/delete', backup_id: backupId })
  }

  async fetchLogbookEvents(hoursBack: number): Promise<HALogbookEvent[]> {
    const end = new Date()
    const start = new Date(end.getTime() - hoursBack * 3600 * 1000)
    const res = await this.sendCommand<HALogbookEvent[]>({
      type: 'logbook/get_events',
      start_time: start.toISOString(),
      end_time: end.toISOString(),
    })
    return Array.isArray(res) ? res : []
  }
}
