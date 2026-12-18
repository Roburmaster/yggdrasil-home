import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HA_ENTITIES } from '../config/haEntities'
import { createDemoMonthlyStats, createDemoPowerHistory, createInitialDemoStates } from '../services/demoData'
import { computeElviaMonthlySummary } from '../services/elvia'
import { HAWebSocketClient } from '../services/haWebSocket'
import { fetchServerInfo, getRelativeHaBridgeWsUrl, type ServerInfo } from '../services/serverSync'
import type {
  ConnectionMode,
  ConnectionStatus,
  HAConnectionConfig,
  HAEntityState,
  HistoryPoint,
  HourlyStatEntry,
} from '../types/ha'
import { parseNumericState } from '../utils/format'

const STORAGE_KEY = 'strom_dashboard_ha_config_v1'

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

export function useHomeAssistant(historyHours: number) {
  const [serverInfo, setServerInfo] = useState<ServerInfo>({
    serverMode: false,
    haosManaged: false,
    managedBy: 'browser_direct',
    version: '',
  })
  const [config, setConfig] = useState<HAConnectionConfig>(loadSavedConfig)
  const [status, setStatus] = useState<ConnectionStatus>(
    config.mode === 'live' ? 'connecting' : 'connected'
  )

  // Sjekk om vi kjører som HAOS Add-on (automatisk SUPERVISOR_TOKEN uten manuelt token!)
  useEffect(() => {
    void fetchServerInfo().then((info) => {
      setServerInfo(info)
      if (info.haosManaged) {
        setConfig((prev) => (prev.mode === 'demo' && !prev.token ? { ...prev, mode: 'live' } : prev))
      }
    })
  }, [])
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
  const [historyLoading, setHistoryLoading] = useState(false)
  const [serviceBusy, setServiceBusy] = useState<string | null>(null)

  const clientRef = useRef<HAWebSocketClient | null>(null)

  const saveConfig = useCallback((next: HAConnectionConfig) => {
    setConfig(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignorer lagringsfeil i privat modus
    }
  }, [])

  // Hent historikk fra live HA
  const refreshLiveHistory = useCallback(async (hours: number) => {
    const client = clientRef.current
    if (!client) return
    setHistoryLoading(true)
    try {
      const data = await client.fetchHistory([HA_ENTITIES.totalPower, HA_ENTITIES.tvRoomPower], hours)
      setHistory(data)
    } catch {
      // Behold eksisterende graf ved forbigående feil
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  // Hent månedens klokketime-statistikk for Elvia kapasitetsledd
  const refreshLiveMonthlyStats = useCallback(async () => {
    const client = clientRef.current
    if (!client) return
    try {
      const entries = await client.fetchMonthlyHourlyEnergy(HA_ENTITIES.totalEnergyKwh)
      setMonthlyStats(entries)
    } catch {
      // Recorder-statistikk kan mangle på helt nye sensorer
    }
  }, [])

  // Koble til live HA eller kjør realistisk 10-sekunders demo-loop
  useEffect(() => {
    if (config.mode === 'demo') {
      clientRef.current?.disconnect()
      clientRef.current = null
      setStatus('connected')
      setError(null)
      setHaVersion('Demo-simulering')
      setStates(createInitialDemoStates())
      setHistory(createDemoPowerHistory(historyHours))
      setMonthlyStats(createDemoMonthlyStats())

      // Oppdater demo-verdier hvert 10. sekund (samme takt som Eva Meter Reader)
      const timer = window.setInterval(() => {
        const now = new Date()
        const iso = now.toISOString()
        setStates((prev) => {
          const prevTotal = parseNumericState(prev[HA_ENTITIES.totalPower]) ?? 3840
          const prevTvClimate = prev[HA_ENTITIES.tvRoomClimate]
          const kuttOn = prev[HA_ENTITIES.effektkuttPrio1]?.state === 'on'
          const tvHeating =
            prevTvClimate?.state === 'heat' &&
            Number(prevTvClimate.attributes.temperature ?? 22) >
              Number(prevTvClimate.attributes.current_temperature ?? 21) &&
            !kuttOn

          const tvW = tvHeating ? Math.round(925 + Math.random() * 22) : 0
          const baseJitter = Math.round((Math.random() - 0.48) * 260)
          const nonTvBase = Math.max(950, Math.min(4800, prevTotal - (parseNumericState(prev[HA_ENTITIES.tvRoomPower]) ?? 0) + baseJitter))
          const nextTotal = nonTvBase + tvW
          const voltage = Number((231.5 + Math.random() * 2.2).toFixed(1))
          const current = Number((nextTotal / voltage).toFixed(1))

          const prevHour = parseNumericState(prev[HA_ENTITIES.hourlyEnergyKwh]) ?? 1.8
          const deltaKwh = (nextTotal / 1000) * (10 / 3600)
          const nextHour = Number((prevHour + deltaKwh).toFixed(3))
          const prevDay = parseNumericState(prev[HA_ENTITIES.dailyEnergyKwh]) ?? 46.8
          const nextDay = Number((prevDay + deltaKwh).toFixed(2))
          const prevTotKwh = parseNumericState(prev[HA_ENTITIES.totalEnergyKwh]) ?? 1842.6
          const nextTotKwh = Number((prevTotKwh + deltaKwh).toFixed(3))

          const remH = (3600 - (now.getMinutes() * 60 + now.getSeconds())) / 3600
          const nextForecast = Number((nextHour + (nextTotal / 1000) * remH).toFixed(2))

          return {
            ...prev,
            [HA_ENTITIES.totalPower]: {
              ...prev[HA_ENTITIES.totalPower],
              state: String(nextTotal),
              last_updated: iso,
            },
            [HA_ENTITIES.voltage]: {
              ...prev[HA_ENTITIES.voltage],
              state: String(voltage),
              last_updated: iso,
            },
            [HA_ENTITIES.current]: {
              ...prev[HA_ENTITIES.current],
              state: String(current),
              last_updated: iso,
            },
            [HA_ENTITIES.tvRoomPower]: {
              ...prev[HA_ENTITIES.tvRoomPower],
              state: String(tvW),
              last_updated: iso,
            },
            [HA_ENTITIES.tvRoomCurrent]: {
              ...prev[HA_ENTITIES.tvRoomCurrent],
              state: (tvW / voltage).toFixed(2),
              last_updated: iso,
            },
            [HA_ENTITIES.hourlyEnergyKwh]: {
              ...prev[HA_ENTITIES.hourlyEnergyKwh],
              state: String(nextHour),
              last_updated: iso,
            },
            [HA_ENTITIES.dailyEnergyKwh]: {
              ...prev[HA_ENTITIES.dailyEnergyKwh],
              state: String(nextDay),
              last_updated: iso,
            },
            [HA_ENTITIES.totalEnergyKwh]: {
              ...prev[HA_ENTITIES.totalEnergyKwh],
              state: String(nextTotKwh),
              last_updated: iso,
            },
            [HA_ENTITIES.hourlyForecastKwh]: {
              ...prev[HA_ENTITIES.hourlyForecastKwh],
              state: String(nextForecast),
              last_updated: iso,
            },
          }
        })
      }, 10000)

      return () => window.clearInterval(timer)
    }

    // Live WebSocket-tilkobling til Home Assistant (via HAOS Supervisor-bro eller direkte URL+token)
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
        setStatus(nextStatus)
        setError(errMsg ?? null)
      },
      onInitialStates: (initialMap, version) => {
        setStates(initialMap)
        setHaVersion(version)
        void refreshLiveHistory(historyHours)
        void refreshLiveMonthlyStats()
      },
      onStateChanged: (entityId, newState) => {
        setStates((prev) => ({ ...prev, [entityId]: newState }))

        // Legg nye effektpunkter direkte til live-grafen
        if (entityId === HA_ENTITIES.totalPower || entityId === HA_ENTITIES.tvRoomPower) {
          const val = parseNumericState(newState)
          if (val !== null) {
            const ts = Date.parse(newState.last_updated) || Date.now()
            setHistory((prev) => {
              const existing = prev[entityId] ?? []
              const cutoff = Date.now() - historyHours * 3600 * 1000
              const trimmed = existing.filter((p) => p.ts >= cutoff)
              return {
                ...prev,
                [entityId]: [...trimmed, { ts, value: val }],
              }
            })
          }
        }
      },
      },
      useBridge
    )

    clientRef.current = client
    client.connect()

    // Oppdater langtidsstatistikk hvert 15. minutt for Elvia-beregning
    const statInterval = window.setInterval(() => {
      void refreshLiveMonthlyStats()
    }, 15 * 60 * 1000)

    return () => {
      window.clearInterval(statInterval)
      client.disconnect()
      clientRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mode, config.url, config.token, serverInfo.haosManaged])

  // Hent historikk på nytt når brukeren endrer tidsvindu (6t / 12t / 24t)
  useEffect(() => {
    if (config.mode === 'demo') {
      setHistory(createDemoPowerHistory(historyHours))
      return
    }
    if (status === 'connected') {
      void refreshLiveHistory(historyHours)
    }
  }, [historyHours, config.mode, status, refreshLiveHistory])

  // Styr TV-rom panelovn temperatur
  const setTvRoomTemperature = useCallback(
    async (nextTemp: number) => {
      const clamped = Math.max(5, Math.min(35, Math.round(nextTemp * 2) / 2))
      if (config.mode === 'demo') {
        setStates((prev) => {
          const current = prev[HA_ENTITIES.tvRoomClimate]
          if (!current) return prev
          const curRoom = Number(current.attributes.current_temperature ?? 21.4)
          const heating = current.state === 'heat' && clamped > curRoom
          return {
            ...prev,
            [HA_ENTITIES.tvRoomClimate]: {
              ...current,
              attributes: {
                ...current.attributes,
                temperature: clamped,
                hvac_action: heating ? 'heating' : 'idle',
              },
              last_updated: new Date().toISOString(),
            },
            [HA_ENTITIES.tvRoomPower]: {
              ...prev[HA_ENTITIES.tvRoomPower],
              state: heating ? '935' : '0',
              last_updated: new Date().toISOString(),
            },
          }
        })
        return
      }

      if (!clientRef.current) return
      setServiceBusy('tv_temp')
      try {
        await clientRef.current.callService(
          'climate',
          'set_temperature',
          { temperature: clamped },
          HA_ENTITIES.tvRoomClimate
        )
      } finally {
        setServiceBusy(null)
      }
    },
    [config.mode]
  )

  // Slå TV-rom ovn av / varme
  const setTvRoomHvacMode = useCallback(
    async (mode: 'heat' | 'off') => {
      if (config.mode === 'demo') {
        setStates((prev) => {
          const current = prev[HA_ENTITIES.tvRoomClimate]
          if (!current) return prev
          const target = Number(current.attributes.temperature ?? 22)
          const room = Number(current.attributes.current_temperature ?? 21.4)
          const heating = mode === 'heat' && target > room
          return {
            ...prev,
            [HA_ENTITIES.tvRoomClimate]: {
              ...current,
              state: mode,
              attributes: {
                ...current.attributes,
                hvac_action: heating ? 'heating' : mode === 'off' ? 'off' : 'idle',
              },
              last_updated: new Date().toISOString(),
            },
            [HA_ENTITIES.tvRoomPower]: {
              ...prev[HA_ENTITIES.tvRoomPower],
              state: heating ? '935' : '0',
              last_updated: new Date().toISOString(),
            },
          }
        })
        return
      }

      if (!clientRef.current) return
      setServiceBusy('tv_mode')
      try {
        await clientRef.current.callService(
          'climate',
          'set_hvac_mode',
          { hvac_mode: mode },
          HA_ENTITIES.tvRoomClimate
        )
      } finally {
        setServiceBusy(null)
      }
    },
    [config.mode]
  )

  // Overstyr / veksle Effektkutt Prio 1 (input_boolean)
  const toggleEffektkuttPrio1 = useCallback(async () => {
    const isCurrentlyOn = states[HA_ENTITIES.effektkuttPrio1]?.state === 'on'
    if (config.mode === 'demo') {
      const nextOn = !isCurrentlyOn
      setStates((prev) => {
        const climate = prev[HA_ENTITIES.tvRoomClimate]
        const saved = parseNumericState(prev[HA_ENTITIES.savedTempTvRoom]) ?? 22
        const currentTarget = Number(climate?.attributes.temperature ?? 22)
        return {
          ...prev,
          [HA_ENTITIES.effektkuttPrio1]: {
            ...prev[HA_ENTITIES.effektkuttPrio1],
            state: nextOn ? 'on' : 'off',
            last_updated: new Date().toISOString(),
          },
          [HA_ENTITIES.savedTempTvRoom]: {
            ...prev[HA_ENTITIES.savedTempTvRoom],
            state: nextOn ? String(currentTarget) : String(saved),
          },
          ...(climate
            ? {
                [HA_ENTITIES.tvRoomClimate]: {
                  ...climate,
                  attributes: {
                    ...climate.attributes,
                    temperature: nextOn ? 10 : saved,
                    hvac_action: nextOn ? 'idle' : 'heating',
                  },
                },
                [HA_ENTITIES.tvRoomPower]: {
                  ...prev[HA_ENTITIES.tvRoomPower],
                  state: nextOn ? '0' : '935',
                },
              }
            : {}),
        }
      })
      return
    }

    if (!clientRef.current) return
    setServiceBusy('effektkutt')
    try {
      await clientRef.current.callService(
        'input_boolean',
        isCurrentlyOn ? 'turn_off' : 'turn_on',
        {},
        HA_ENTITIES.effektkuttPrio1
      )
    } finally {
      setServiceBusy(null)
    }
  }, [config.mode, states])

  // Generisk service-kall for valgfrie egne kort (switch, light, input_boolean, climate)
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

  const hourlyEnergyKwh = parseNumericState(states[HA_ENTITIES.hourlyEnergyKwh])

  const elviaSummary = useMemo(
    () =>
      computeElviaMonthlySummary(
        monthlyStats,
        hourlyEnergyKwh,
        config.mode === 'demo' ? 'demo' : 'ha_statistics'
      ),
    [monthlyStats, hourlyEnergyKwh, config.mode]
  )

  return {
    serverInfo,
    config,
    saveConfig,
    status,
    error,
    haVersion,
    states,
    history,
    historyLoading,
    elviaSummary,
    serviceBusy,
    setTvRoomTemperature,
    setTvRoomHvacMode,
    toggleEffektkuttPrio1,
    callEntityService,
    refreshHistory: () => refreshLiveHistory(historyHours),
  }
}
