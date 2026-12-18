export interface HAEntityState {
  entity_id: string
  state: string
  attributes: Record<string, unknown>
  last_changed: string
  last_updated: string
}

export interface HistoryPoint {
  ts: number // Unix ms
  value: number
}

export interface HourlyStatEntry {
  startMs: number
  endMs: number
  kwh: number
}

export interface ElviaPeakHour {
  dateKey: string // YYYY-MM-DD (lokal tid)
  startMs: number
  hourLabel: string // f.eks. "16:00–17:00"
  dateLabel: string // f.eks. "12. des"
  kwh: number
  isCurrentHour?: boolean
}

export interface ElviaMonthlySummary {
  peaks: ElviaPeakHour[]
  averageKw: number | null
  tier: number | null
  tierLabel: string
  price2027Nok: number | null
  distinctDaysWithData: number
  daysAbove5Kw: number
  targetMarginKw: number | null
  source: 'ha_statistics' | 'hybrid_engine' | 'demo' | 'insufficient_data'
}

export interface EnergyEngineCollectorStatus {
  collectorMode: 'server_ha' | 'client_push'
  connected: boolean
  configuredEntityId: string
}

export interface EnergyEngineSnapshot {
  schemaVersion: 1
  revision: string | null
  updatedAt: string | null
  sourceEntityId: string
  hourKey: string | null
  dayKey: string | null
  hourlyKwh: number
  dailyKwh: number
  totalKwh: number
  lastPowerW: number | null
  lastSampleMs: number | null
  sampleCount: number
  gapCount: number
  hourlyHistory: HourlyStatEntry[]
  collector?: EnergyEngineCollectorStatus
}

export type ConnectionMode = 'live' | 'demo'

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'error'

export interface HAConnectionConfig {
  url: string
  token: string
  mode: ConnectionMode
}

export interface DiscoveredPowerEntity {
  entityId: string
  name: string
  domain: string
  deviceClass: string
  state: string
  numericValue: number | null
  unit: string
  lastUpdated: string
  areaHint?: string
}

export interface HAAutomationTraceSummary {
  item_id: string
  run_id: string
  state: string
  script_execution?: string
  timestamp: {
    start: string
    finish?: string
  }
  trigger?: string
  last_step?: string
  error?: string
}

export interface HAAutomationTraceStep {
  path: string
  timestamp: string
  result?: Record<string, unknown>
  changed_variables?: Record<string, unknown>
  error?: string
}

export interface HAAutomationTraceDetail extends HAAutomationTraceSummary {
  trace?: Record<string, HAAutomationTraceStep[]>
  config?: Record<string, unknown>
}
