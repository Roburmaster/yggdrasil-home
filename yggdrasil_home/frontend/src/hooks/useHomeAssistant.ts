import { historyRows, selectArchive } from '../services/archive'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  autoDetectEntityBindings,
  DEMO_ENTITY_BINDINGS,
  EMPTY_ENTITY_BINDINGS,
  type EntityBindings,
} from '../config/haEntities'
import { createDemoMonthlyStats, createDemoForecast, createDemoPowerHistory, createDemoSensorHistory, createInitialDemoStates } from '../services/demoData'
import { computeElviaMonthlySummary } from '../services/elvia'
import { EARLIER_LIMIT_KW, powerGoals, storedLimit } from '../config/powerLimit'
import { fetchEnergySnapshot, pushEnergySample, resetEnergyEngine } from '../services/energyApi'
import { HAWebSocketClient } from '../services/haWebSocket'
import {
  serverInfo as getServerInfo,
  refreshInfo,
  shared,
  getRelativeHaBridgeWsUrl,
  saveShared,
} from '../services/serverSync'
import type {
  ConnectionMode,
  ConnectionStatus,
  EnergyEngineSnapshot,
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HABackupApi,
  HABackupConfigUpdate,
  HAConnectionConfig,
  HAEntityState,
  HALogbookEvent,
  HistoryPoint,
  HourlyStatEntry,
} from '../types/ha'
import { demoLightAttributes } from '../utils/light'
import { demoShowcaseService, type ForecastKind, type ForecastPoint } from '../utils/showcase'
import { bindingValue, parseNumericState } from '../utils/format'
import { localHourKey } from '../utils/hybridEnergy'
import type { HAStructureSnapshot } from '../utils/haFloorplanImport'
import { demoRatatosk } from '../ratatosk/demo'
import type { RatatoskApi } from '../ratatosk/types'

const STORAGE_KEY = 'yggdrasil_ha_config_v1'
const BINDINGS_STORAGE_KEY = 'yggdrasil_entity_bindings_v1'

const DEFAULT_CONFIG: HAConnectionConfig = {
  url: 'http://homeassistant.local',
  token: '',
  mode: 'demo',
}

function loadSavedConfig(): HAConnectionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw) as Partial<HAConnectionConfig>
    const token = typeof parsed.token === 'string' ? parsed.token : ''
    const url = typeof parsed.url === 'string' && parsed.url.trim() ? parsed.url : DEFAULT_CONFIG.url
    const mode: ConnectionMode = parsed.mode === 'live' && token.trim() ? 'live' : 'demo'
    return { url, token, mode }
  } catch {
    return DEFAULT_CONFIG
  }
}

function loadSavedBindings(): EntityBindings {
  try {
    if (shared.bindings) return { ...EMPTY_ENTITY_BINDINGS, ...(shared.bindings as Partial<EntityBindings>) }
    const raw = localStorage.getItem(BINDINGS_STORAGE_KEY)
    if (!raw) return EMPTY_ENTITY_BINDINGS
    const parsed = JSON.parse(raw) as Partial<EntityBindings>
    return { ...EMPTY_ENTITY_BINDINGS, ...parsed }
  } catch {
    return EMPTY_ENTITY_BINDINGS
  }
}

export function useHomeAssistant(historyHours: number) {
  const [serverInfo, setServerInfo] = useState(getServerInfo)
  useEffect(() => {
    if (!serverInfo.canPair) return
    const timer = window.setInterval(() => {
      void refreshInfo().then(setServerInfo).catch(() => {})
    }, 60000)
    return () => window.clearInterval(timer)
  }, [serverInfo.canPair])
  const [config, setConfig] = useState<HAConnectionConfig>(() => {
    const saved = loadSavedConfig()
    return serverInfo.haosManaged && !saved.token ? { ...saved, mode: 'live' } : saved
  })
  const [liveBindings, setLiveBindings] = useState<EntityBindings>(loadSavedBindings)
  const [snapshotReady, setSnapshotReady] = useState(false)
  const [status, setStatus] = useState<ConnectionStatus>(
    config.mode === 'live' ? 'connecting' : 'connected'
  )
  const [error, setError] = useState<string | null>(null)
  const [haVersion, setHaVersion] = useState<string>('')
  const [states, setStates] = useState<Record<string, HAEntityState>>(() =>
    config.mode === 'demo' ? createInitialDemoStates() : {}
  )
  const [history, setHistory] = useState<Record<string, HistoryPoint[]>>(() =>
    config.mode === 'demo' ? createDemoPowerHistory(historyHours) : {}
  )
  const [monthlyStats, setMonthlyStats] = useState<HourlyStatEntry[]>(() =>
    config.mode === 'demo' ? createDemoMonthlyStats() : []
  )
  const [energySnapshot, setEnergySnapshot] = useState<EnergyEngineSnapshot | null>(null)
  const [liveLogEvents, setLiveLogEvents] = useState<HALogbookEvent[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [serviceBusy, setServiceBusy] = useState<string | null>(null)

  const statesRef = useRef(states)
  statesRef.current = states
  const clientRef = useRef<HAWebSocketClient | null>(null)
  const liveBindingsRef = useRef(liveBindings)
  liveBindingsRef.current = liveBindings
  const historyHoursRef = useRef(historyHours)
  historyHoursRef.current = historyHours

  // Aktive sensor-koblinger: demo-ID-er i Demo-modus, brukerens/auto-oppdagede i Live-modus
  const activeBindings: EntityBindings =
    config.mode === 'demo' ? DEMO_ENTITY_BINDINGS : liveBindings

  const configured = useRef(Boolean(shared.bindings) || Object.values(liveBindings).some(Boolean))
  const [storedLimitKw, setStoredLimitKw] = useState(() => storedLimit(shared.powerLimit))
  const [limitChosen, setLimitChosen] = useState(false)
  const updatePowerLimit = useCallback((limitKw: number | null) => {
    setLimitChosen(true)
    setStoredLimitKw(limitKw)
    saveShared('powerLimit', { limitKw })
  }, [])
  // The demo shows an example until a limit is chosen.
  const goals = useMemo(
    () => powerGoals(storedLimitKw ?? (config.mode === 'demo' && !limitChosen ? EARLIER_LIMIT_KW : null)),
    [storedLimitKw, config.mode, limitChosen]
  )
  const updateBindings = useCallback((next: EntityBindings) => {
    configured.current = true
    liveBindingsRef.current = next
    setLiveBindings(next)
    try {
      localStorage.setItem(BINDINGS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // ignore
    }
    saveShared('bindings', next)
  }, [])

  const saveConfig = useCallback((next: HAConnectionConfig) => {
    setConfig(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // ignore
    }
  }, [])

  // Hent historikk fra live HA
  const refreshLiveHistory = useCallback(async (hours: number, bindingsOverride?: EntityBindings) => {
    const client = clientRef.current
    if (!client) return
    const b = bindingsOverride ?? liveBindingsRef.current
    const ids = [b.totalPower, b.primaryClimatePower].filter(Boolean)
    if (ids.length === 0) return

    setHistoryLoading(true)
    try {
      const data = await client.fetchHistory(ids, hours)
      if (client !== clientRef.current || b !== liveBindingsRef.current) return
      for (const id of new Set(ids)) {
        if (statesRef.current[id]?.attributes.unit_of_measurement === 'kW') {
          data[id] = (data[id] ?? []).map(point => ({ ...point, value: point.value * 1000 }))
        }
      }
      setHistory(data)
    } catch {
      // Behold eksisterende graf
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  // Historikk for sensorkort. Ny identitet når tilkoblingen er klar, så kortene henter på nytt.
  const loadSensorHistory = useCallback(async (ids: string[], hours: number) => {
    if (config.mode === 'demo') return createDemoSensorHistory(ids, hours, statesRef.current)
    if (!snapshotReady || !clientRef.current) throw Error()
    return clientRef.current.fetchSensorHistory(ids, hours)
  }, [config.mode, snapshotReady])

  // Værvarsel som oppdateres så lenge kortet vises. Ny identitet når tilkoblingen er klar.
  const subscribeForecast = useCallback((entityId: string, kind: ForecastKind, onForecast: (points: ForecastPoint[]) => void) => {
    if (config.mode === 'demo') {
      onForecast(createDemoForecast(kind))
      return () => {}
    }
    const client = clientRef.current
    if (!snapshotReady || !client) return () => {}
    let stopped = false
    const stop = client.subscribeForecast(entityId, kind, points => { if (!stopped) onForecast(points) }).catch(() => undefined)
    return () => {
      stopped = true
      void stop.then(end => end?.())
    }
  }, [config.mode, snapshotReady])

  // Bilder fra HA nås gjennom Ingress eller direkte adresse, men ikke fra port 8099.
  const assetUrl = useCallback((path: string): string | null => {
    if (config.mode === 'demo') return null
    if (/^https?:\/\//.test(path)) return path
    if (!path.startsWith('/') || path.startsWith('//')) return null
    if (window.location.pathname.includes('/api/hassio_ingress/')) return path
    const base = config.url.trim().replace(/\/+$/, '')
    return config.token.trim() && /^https?:\/\//.test(base) ? base + path : null
  }, [config.mode, config.url, config.token])

  // Hent månedens klokketime-statistikk for kapasitetsledd
  const refreshLiveMonthlyStats = useCallback(async (bindingsOverride?: EntityBindings) => {
    const client = clientRef.current
    if (!client) return
    const b = bindingsOverride ?? liveBindingsRef.current
    if (!b.totalEnergyKwh) return
    try {
      const entries = await client.fetchMonthlyHourlyEnergy(
        b.totalEnergyKwh, statesRef.current[b.totalEnergyKwh]?.attributes.unit_of_measurement === 'Wh'
      )
      if (client === clientRef.current && b === liveBindingsRef.current) setMonthlyStats(entries)
    } catch {
      // ignore
    }
  }, [])

  // Koble til live HA eller kjør generisk demo-simulering
  useEffect(() => {
    if (config.mode === 'demo') {
      clientRef.current?.disconnect()
      clientRef.current = null
      setStatus('connected')
      setError(null)
      setHaVersion('Demo')
      setStates(createInitialDemoStates())
      setHistory(createDemoPowerHistory(historyHours))
      setMonthlyStats(createDemoMonthlyStats())

      const b = DEMO_ENTITY_BINDINGS
      const timer = window.setInterval(() => {
        const now = new Date()
        const iso = now.toISOString()
        setStates((prev) => {
          const prevTotal = parseNumericState(prev[b.totalPower]) ?? 3680
          const prevClimate = prev[b.primaryClimate]
          const kuttOn = prev[b.peakGuardToggle]?.state === 'on'
          const heating =
            prevClimate?.state === 'heat' &&
            Number(prevClimate.attributes.temperature ?? 22) >
              Number(prevClimate.attributes.current_temperature ?? 21) &&
            !kuttOn

          const heaterW = heating ? Math.round(910 + Math.random() * 22) : 0
          const baseJitter = Math.round((Math.random() - 0.48) * 240)
          const nonHeaterBase = Math.max(
            900,
            Math.min(4600, prevTotal - (parseNumericState(prev[b.primaryClimatePower]) ?? 0) + baseJitter)
          )
          const nextTotal = nonHeaterBase + heaterW
          const voltage = Number((231.5 + Math.random() * 2.0).toFixed(1))
          const current = Number((nextTotal / voltage).toFixed(1))

          const prevHour = parseNumericState(prev[b.hourlyEnergyKwh]) ?? 1.8
          const deltaKwh = (nextTotal / 1000) * (10 / 3600)
          const nextHour = Number((prevHour + deltaKwh).toFixed(3))
          const prevDay = parseNumericState(prev[b.dailyEnergyKwh]) ?? 41.6
          const nextDay = Number((prevDay + deltaKwh).toFixed(2))
          const prevTotKwh = parseNumericState(prev[b.totalEnergyKwh]) ?? 1420.5
          const nextTotKwh = Number((prevTotKwh + deltaKwh).toFixed(3))

          const remH = (3600 - (now.getMinutes() * 60 + now.getSeconds())) / 3600
          const nextForecast = Number((nextHour + (nextTotal / 1000) * remH).toFixed(2))

          return {
            ...prev,
            [b.totalPower]: { ...prev[b.totalPower], state: String(nextTotal), last_updated: iso },
            [b.voltage]: { ...prev[b.voltage], state: String(voltage), last_updated: iso },
            [b.current]: { ...prev[b.current], state: String(current), last_updated: iso },
            [b.primaryClimatePower]: { ...prev[b.primaryClimatePower], state: String(heaterW), last_updated: iso },
            [b.primaryClimateCurrent]: {
              ...prev[b.primaryClimateCurrent],
              state: (heaterW / voltage).toFixed(2),
              last_updated: iso,
            },
            [b.hourlyEnergyKwh]: { ...prev[b.hourlyEnergyKwh], state: String(nextHour), last_updated: iso },
            [b.dailyEnergyKwh]: { ...prev[b.dailyEnergyKwh], state: String(nextDay), last_updated: iso },
            [b.totalEnergyKwh]: { ...prev[b.totalEnergyKwh], state: String(nextTotKwh), last_updated: iso },
            [b.hourlyForecastKwh]: { ...prev[b.hourlyForecastKwh], state: String(nextForecast), last_updated: iso },
          }
        })
      }, 10000)

      return () => window.clearInterval(timer)
    }

    // Live WebSocket-tilkobling til Home Assistant (HAOS Supervisor-bro eller direkte)
    setSnapshotReady(false)
    setError(null)
    setHaVersion('')
    setStates({})
    setHistory({})
    setMonthlyStats([])
    const useBridge = serverInfo.haosManaged && !config.token.trim()
    const targetWsUrl = useBridge ? getRelativeHaBridgeWsUrl() : config.url
    const client = new HAWebSocketClient(
      targetWsUrl,
      useBridge ? '' : config.token,
      {
        onStatusChange: (nextStatus, errMsg) => {
          setSnapshotReady(false)
          setStatus(nextStatus)
          setError(errMsg ?? null)
        },
        onInitialStates: (initialMap, version) => {
          setSnapshotReady(true)
          statesRef.current = initialMap
          setStates(initialMap)
          setHaVersion(version)

          // Auto-oppdag relevante sensorer hvis ingen koblinger er satt ennå
          let effectiveBindings = liveBindingsRef.current
          if (!configured.current) {
            effectiveBindings = autoDetectEntityBindings(initialMap)
            if (Object.values(effectiveBindings).some(Boolean)) updateBindings(effectiveBindings)
          }

          void refreshLiveHistory(historyHours, effectiveBindings)
          void refreshLiveMonthlyStats(effectiveBindings)
          void fetchEnergySnapshot().then(snap => {
            if (snap) setEnergySnapshot(snap)
          })
          if (!serverInfo.haosManaged && effectiveBindings.totalPower) {
            const p = bindingValue(initialMap[effectiveBindings.totalPower])
            if (p !== null) {
              void pushEnergySample(effectiveBindings.totalPower, p, Date.now()).then(snap => {
                if (snap) setEnergySnapshot(snap)
              })
            }
          }
        },
        onCaughtUp: () => {
          // The graph has no points from the sleep.
          void refreshLiveHistory(historyHoursRef.current)
          void fetchEnergySnapshot().then(snap => {
            if (snap) setEnergySnapshot(snap)
          })
        },
        onStateChanged: (entityId, newState) => {
          const prevEntity = statesRef.current[entityId]
          if (newState === null) {
            setStates(prev => {
              const next = { ...prev }
              delete next[entityId]
              return next
            })
            return
          }
          setStates((prev) => ({ ...prev, [entityId]: newState }))

          // Record meaningful live activations/changes (skip noisy numeric sensor ticks)
          const domain = entityId.split('.')[0] ?? ''
          const isNumericSensor = domain === 'sensor' && Boolean(newState.attributes?.unit_of_measurement)
          const stateChanged = prevEntity !== undefined && prevEntity.state !== newState.state
          const triggeredChanged =
            domain === 'automation' &&
            newState.attributes?.last_triggered &&
            newState.attributes.last_triggered !== prevEntity?.attributes?.last_triggered
          const targetTempChanged =
            domain === 'climate' &&
            prevEntity !== undefined &&
            typeof newState.attributes?.temperature === 'number' &&
            newState.attributes.temperature !== prevEntity.attributes?.temperature
          if (!isNumericSensor && (stateChanged || triggeredChanged || targetTempChanged)) {
            const whenSec = (Date.parse(newState.last_updated) || Date.now()) / 1000
            const friendly = String(newState.attributes?.friendly_name ?? entityId)
            const msg = triggeredChanged
              ? 'triggered'
              : targetTempChanged && !stateChanged
                ? `target ${newState.attributes.temperature} °C`
                : undefined
            setLiveLogEvents(prev => [
              {
                when: whenSec,
                entity_id: entityId,
                domain,
                name: friendly,
                state: newState.state,
                message: msg,
              },
              ...prev.slice(0, 199),
            ])
          }

          const b = liveBindingsRef.current
          if (entityId === b.totalPower || entityId === b.primaryClimatePower) {
            const val = bindingValue(newState)
            if (val !== null) {
              const ts = Date.parse(newState.last_updated) || Date.now()
              setHistory((prev) => {
                const existing = prev[entityId] ?? []
                const cutoff = Date.now() - historyHours * 3600 * 1000
                const trimmed = existing.filter((p) => p.ts >= cutoff)
                return { ...prev, [entityId]: [...trimmed, { ts, value: val }] }
              })
              if (entityId === b.totalPower && !serverInfo.haosManaged) {
                void pushEnergySample(entityId, val, Date.now()).then(snap => {
                  if (snap) setEnergySnapshot(snap)
                })
              }
            }
          }
        },
      },
      useBridge
    )

    clientRef.current = client
    client.connect()

    const statInterval = window.setInterval(() => {
      void refreshLiveMonthlyStats()
    }, 15 * 60 * 1000)

    const energyInterval = window.setInterval(() => {
      void fetchEnergySnapshot().then(snap => {
        if (snap) setEnergySnapshot(snap)
      })
    }, 10_000)

    return () => {
      window.clearInterval(statInterval)
      window.clearInterval(energyInterval)
      client.disconnect()
      clientRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mode, config.url, config.token, serverInfo.haosManaged])

  useEffect(() => {
    if (config.mode === 'demo') {
      setHistory(createDemoPowerHistory(historyHours))
      return
    }
    if (status === 'connected') {
      void refreshLiveHistory(historyHours)
    }
  }, [historyHours, config.mode, status, refreshLiveHistory])

  useEffect(() => {
    if (config.mode !== 'live') return
    setHistory({})
    setMonthlyStats([])
    if (clientRef.current && status === 'connected') {
      void refreshLiveHistory(historyHours)
      void refreshLiveMonthlyStats()
    }
  }, [liveBindings])

  const fetchHaStructure = useCallback(async (): Promise<HAStructureSnapshot | null> => {
    if (config.mode !== 'live' || !clientRef.current) return null
    try {
      return await clientRef.current.fetchHaStructure()
    } catch {
      return null
    }
  }, [config.mode])

  // Generisk styring av primær varme-enhet
  const setPrimaryClimateTemp = useCallback(
    async (nextTemp: number) => {
      const entityId = activeBindings.primaryClimate
      if (!entityId) return
      const clamped = Math.max(5, Math.min(35, Math.round(nextTemp * 2) / 2))
      if (config.mode === 'demo') {
        setStates((prev) => {
          const current = prev[entityId]
          if (!current) return prev
          const curRoom = Number(current.attributes.current_temperature ?? 21.4)
          const heating = current.state === 'heat' && clamped > curRoom
          return {
            ...prev,
            [entityId]: {
              ...current,
              attributes: {
                ...current.attributes,
                temperature: clamped,
                hvac_action: heating ? 'heating' : 'idle',
              },
              last_updated: new Date().toISOString(),
            },
            ...(activeBindings.primaryClimatePower && prev[activeBindings.primaryClimatePower]
              ? {
                  [activeBindings.primaryClimatePower]: {
                    ...prev[activeBindings.primaryClimatePower],
                    state: heating ? '920' : '0',
                    last_updated: new Date().toISOString(),
                  },
                }
              : {}),
          }
        })
        return
      }
      if (!clientRef.current) return
      setServiceBusy('climate_temp')
      try {
        await clientRef.current.callService('climate', 'set_temperature', { temperature: clamped }, entityId)
      } finally {
        setServiceBusy(null)
      }
    },
    [config.mode, activeBindings.primaryClimate, activeBindings.primaryClimatePower]
  )

  const setPrimaryClimateMode = useCallback(
    async (mode: 'heat' | 'off') => {
      const entityId = activeBindings.primaryClimate
      if (!entityId) return
      if (config.mode === 'demo') {
        setStates((prev) => {
          const current = prev[entityId]
          if (!current) return prev
          const target = Number(current.attributes.temperature ?? 22)
          const room = Number(current.attributes.current_temperature ?? 21.4)
          const heating = mode === 'heat' && target > room
          return {
            ...prev,
            [entityId]: {
              ...current,
              state: mode,
              attributes: {
                ...current.attributes,
                hvac_action: heating ? 'heating' : mode === 'off' ? 'off' : 'idle',
              },
              last_updated: new Date().toISOString(),
            },
            ...(activeBindings.primaryClimatePower && prev[activeBindings.primaryClimatePower]
              ? {
                  [activeBindings.primaryClimatePower]: {
                    ...prev[activeBindings.primaryClimatePower],
                    state: heating ? '920' : '0',
                    last_updated: new Date().toISOString(),
                  },
                }
              : {}),
          }
        })
        return
      }
      if (!clientRef.current) return
      setServiceBusy('climate_mode')
      try {
        await clientRef.current.callService('climate', 'set_hvac_mode', { hvac_mode: mode }, entityId)
      } finally {
        setServiceBusy(null)
      }
    },
    [config.mode, activeBindings.primaryClimate, activeBindings.primaryClimatePower]
  )

  const togglePeakGuard = useCallback(async () => {
    const toggleId = activeBindings.peakGuardToggle
    if (!toggleId) return
    const isCurrentlyOn = states[toggleId]?.state === 'on'
    if (config.mode === 'demo') {
      const nextOn = !isCurrentlyOn
      setStates((prev) => {
        const climateId = activeBindings.primaryClimate
        const climate = climateId ? prev[climateId] : undefined
        const savedId = activeBindings.savedTempHelper
        const saved = savedId ? parseNumericState(prev[savedId]) ?? 22 : 22
        const currentTarget = Number(climate?.attributes.temperature ?? 22)
        return {
          ...prev,
          [toggleId]: {
            ...prev[toggleId],
            state: nextOn ? 'on' : 'off',
            last_updated: new Date().toISOString(),
          },
          ...(savedId && prev[savedId]
            ? {
                [savedId]: {
                  ...prev[savedId],
                  state: nextOn ? String(currentTarget) : String(saved),
                },
              }
            : {}),
          ...(climate && climateId
            ? {
                [climateId]: {
                  ...climate,
                  attributes: {
                    ...climate.attributes,
                    temperature: nextOn ? 10 : saved,
                    hvac_action: nextOn ? 'idle' : 'heating',
                  },
                },
              }
            : {}),
          ...(activeBindings.primaryClimatePower && prev[activeBindings.primaryClimatePower]
            ? {
                [activeBindings.primaryClimatePower]: {
                  ...prev[activeBindings.primaryClimatePower],
                  state: nextOn ? '0' : '920',
                },
              }
            : {}),
        }
      })
      return
    }
    if (!clientRef.current) return
    setServiceBusy('peak_guard')
    try {
      await clientRef.current.callService(
        'input_boolean',
        isCurrentlyOn ? 'turn_off' : 'turn_on',
        {},
        toggleId
      )
    } finally {
      setServiceBusy(null)
    }
  }, [config.mode, states, activeBindings])

  const callEntityService = useCallback(
    async (
      domain: string,
      service: string,
      serviceData: Record<string, unknown>,
      targetEntityId: string
    ) => {
      if (config.mode === 'demo') {
        setStates((prev) => {
          const cur = prev[targetEntityId]
          if (!cur) return prev
          const simulated = demoShowcaseService(cur, service, serviceData)
          if (simulated) return { ...prev, [targetEntityId]: simulated }
          if (service === 'toggle') {
            return {
              ...prev,
              [targetEntityId]: {
                ...cur,
                state: cur.state === 'on' ? 'off' : 'on',
                last_updated: new Date().toISOString(),
              },
            }
          }
          if (service === 'turn_on' || service === 'turn_off') {
            return {
              ...prev,
              [targetEntityId]: {
                ...cur,
                state: service === 'turn_on' ? 'on' : 'off',
                attributes:
                  domain === 'light' && service === 'turn_on'
                    ? demoLightAttributes(cur.attributes, serviceData)
                    : cur.attributes,
                last_updated: new Date().toISOString(),
              },
            }
          }
          if (domain === 'climate' && service === 'set_temperature' && typeof serviceData.temperature === 'number') {
            return {
              ...prev,
              [targetEntityId]: {
                ...cur,
                attributes: { ...cur.attributes, temperature: serviceData.temperature },
                last_updated: new Date().toISOString(),
              },
            }
          }
          if (domain === 'climate' && service === 'set_hvac_mode' && typeof serviceData.hvac_mode === 'string') {
            return {
              ...prev,
              [targetEntityId]: {
                ...cur,
                state: serviceData.hvac_mode,
                last_updated: new Date().toISOString(),
              },
            }
          }
          return prev
        })
        return
      }
      if (!clientRef.current) return
      setServiceBusy(targetEntityId)
      try {
        await clientRef.current.callService(domain, service, serviceData, targetEntityId)
      } finally {
        setServiceBusy(null)
      }
    },
    [config.mode]
  )

  const resetEnergyCounters = useCallback(async () => {
    const ok = await resetEnergyEngine()
    if (ok) {
      const snap = await fetchEnergySnapshot()
      setEnergySnapshot(snap)
    }
    return ok
  }, [])

  const haHourlyEnergyKwh = activeBindings.hourlyEnergyKwh
    ? bindingValue(states[activeBindings.hourlyEnergyKwh])
    : null
  const engineHourlyReady =
    config.mode === 'live' &&
    energySnapshot !== null &&
    Boolean(activeBindings.totalPower) &&
    energySnapshot.sourceEntityId === activeBindings.totalPower &&
    energySnapshot.sampleCount > 0
  const effectiveHourlyEnergyKwh =
    haHourlyEnergyKwh !== null
      ? haHourlyEnergyKwh
      : engineHourlyReady
        ? energySnapshot.hourKey === localHourKey(new Date())
          ? energySnapshot.hourlyKwh
          : 0
        : null

  const capacitySummary = useMemo(() => {
    if (config.mode === 'demo') {
      return computeElviaMonthlySummary(monthlyStats, effectiveHourlyEnergyKwh, 'demo', goals)
    }
    if (monthlyStats.length > 0) {
      return computeElviaMonthlySummary(monthlyStats, effectiveHourlyEnergyKwh, 'ha_statistics', goals)
    }
    if (engineHourlyReady) {
      return computeElviaMonthlySummary(
        energySnapshot.hourlyHistory ?? [],
        effectiveHourlyEnergyKwh,
        'hybrid_engine',
        goals
      )
    }
    return computeElviaMonthlySummary([], effectiveHourlyEnergyKwh, 'ha_statistics', goals)
  }, [monthlyStats, effectiveHourlyEnergyKwh, config.mode, engineHourlyReady, energySnapshot, goals])

  const canManageHaBackup =
    Boolean(serverInfo.canReset) &&
    config.mode === 'live' &&
    status === 'connected' &&
    snapshotReady &&
    (!serverInfo.haosManaged || (Boolean(serverInfo.canPair) && !config.token.trim()))

  const haBackup = useMemo<HABackupApi | undefined>(() => {
    if (!canManageHaBackup) return undefined
    const client = () => {
      if (!clientRef.current) throw new Error('Not connected')
      return clientRef.current
    }
    return {
      getConfig: () => client().fetchBackupConfig(),
      updateConfig: (update: HABackupConfigUpdate) => client().updateBackupConfig(update),
      getAgents: () => client().fetchBackupAgents(),
      getInfo: () => client().fetchBackupInfo(),
      startAutomatic: () => client().triggerAutomaticBackup(),
      deleteBackup: (backupId: string) => client().deleteBackup(backupId),
    }
  }, [canManageHaBackup])

  // Ratatosk talks to registries and ZHA with admin commands, so it is never offered on
  // paired tablets or to non-admin users (the bridge allowlist rejects these commands there anyway).
  const ratatosk = useMemo<RatatoskApi | null>(() => {
    if (config.mode === 'demo') return demoRatatosk()
    const client = clientRef.current
    if (config.mode !== 'live' || status !== 'connected' || serverInfo.canEdit === false || !client) return null
    const base = /^https?:\/\//.test(config.url.trim()) ? config.url.trim().replace(/\/+$/, '') : null
    const inIngress = typeof window !== 'undefined' && window.location.pathname.includes('/api/hassio_ingress/')
    return {
      demo: false,
      listDevices: () => client.listDeviceRegistry(),
      listAreas: () => client.listAreaRegistry(),
      listEntities: () => client.listEntityRegistry(),
      watchRegistry: onChange => client.watchRegistries(onChange),
      updateDevice: (deviceId, update) => client.updateDeviceRegistry(deviceId, update),
      zhaDevices: () => client.fetchZhaDevices(),
      zhaScan: () => client.updateZhaTopology(),
      zhaPermit: (duration, ieee, onEvent) => client.permitZhaJoin(duration, ieee, onEvent),
      deviceUrl: deviceId => {
        const path = '/config/devices/device/' + encodeURIComponent(deviceId)
        if (inIngress) return path
        return config.token.trim() && base ? base + path : null
      },
    }
  }, [config.mode, config.url, config.token, status, serverInfo.canEdit])

    return {
    serverInfo,
    config,
    saveConfig,
    bindings: activeBindings,
    updateBindings,
    goals,
    updatePowerLimit,
    snapshotReady,
    status,
    error,
    haVersion,
    states,
    history,
    historyLoading,
    capacitySummary,
    startHaBackup: async () => {
      if (!serverInfo.canPair || config.mode !== 'live' || !clientRef.current || config.token.trim()) throw Error()
      await clientRef.current.triggerAutomaticBackup()
    },
    haBackup,
    subscribeForecast,
    assetUrl,
    loadAuditHours: async (from: number, until: number) => {
      if (config.mode !== 'live') return null
      const id = activeBindings.totalEnergyKwh
      const unit = statesRef.current[id]?.attributes.unit_of_measurement
      const client = clientRef.current
      const within = (row: { startMs: number; endMs: number }) =>
        row.startMs >= from && row.endMs <= Math.min(until, Date.now())
      if (id && client && (unit === 'Wh' || unit === 'kWh')) {
        const rows = await client.fetchMonthlyHourlyEnergy(id, unit === 'Wh', { from, until }).catch(() => [])
        if (client !== clientRef.current || liveBindingsRef.current.totalEnergyKwh !== id) throw Error()
        if (rows.some(within)) return { rows: rows.filter(within), estimated: false }
      }
      if (serverInfo.canReset) {
        const archived = await historyRows(from, until, 3600000).catch(() => [])
        const available = selectArchive(archived)
        if (available) return available
        if (archived.some(row => row.current)) return null
      }
      if (!engineHourlyReady) return null
      const rows = energySnapshot.hourlyHistory.filter(within)
      return rows.length ? { rows, estimated: true } : null
    },
    energySnapshot,
    resetEnergyCounters,
    serviceBusy,
    setPrimaryClimateTemp,
    setPrimaryClimateMode,
    togglePeakGuard,
    callEntityService,
    fetchHaStructure,
    ratatosk,
    fetchAutomationTraces: async (itemId?: string): Promise<HAAutomationTraceSummary[]> => {
      if (config.mode !== 'live' || !clientRef.current) return []
      return clientRef.current.fetchAutomationTraces(itemId)
    },
    fetchAutomationTraceDetail: async (
      itemId: string,
      runId: string
    ): Promise<HAAutomationTraceDetail | null> => {
      if (config.mode !== 'live' || !clientRef.current) return null
      return clientRef.current.fetchAutomationTraceDetail(itemId, runId)
    },
    liveLogEvents,
    fetchLogbookEvents: async (hoursBack: number): Promise<HALogbookEvent[]> => {
      if (config.mode !== 'live' || !clientRef.current) return []
      return clientRef.current.fetchLogbookEvents(hoursBack)
    },
    loadSensorHistory,
    refreshHistory: () => refreshLiveHistory(historyHours),
  }
}
