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
  marginTo5Kw: number | null
  source: 'ha_statistics' | 'demo' | 'insufficient_data'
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
