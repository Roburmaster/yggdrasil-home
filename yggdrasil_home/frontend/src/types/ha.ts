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
  /** Null when no limit is chosen. */
  daysAboveLimit: number | null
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

export type HABackupDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
export type HABackupRecurrence = 'never' | 'daily' | 'custom_days'

export interface HABackupAgent {
  agent_id: string
  name: string
}

export interface HABackupRetentionConfig {
  copies: number | null
  days: number | null
}

export interface HABackupAgentConfig {
  protected: boolean
  retention?: HABackupRetentionConfig | null
}

export interface HABackupConfig {
  agents: Record<string, HABackupAgentConfig>
  automatic_backups_configured: boolean
  create_backup: {
    agent_ids: string[]
    include_addons: string[] | null
    include_all_addons: boolean
    include_database: boolean
    include_folders: string[] | null
    name: string | null
    password: string | null
  }
  last_attempted_automatic_backup: string | null
  last_completed_automatic_backup: string | null
  last_completed_automatic_backup_size?: number | null
  next_automatic_backup?: string | null
  retention: HABackupRetentionConfig
  schedule: {
    days: HABackupDay[]
    recurrence: HABackupRecurrence
    time: string | null
  }
}

export interface HABackupConfigUpdate {
  agents?: Record<string, { protected?: boolean }>
  automatic_backups_configured?: boolean
  create_backup?: {
    agent_ids?: string[]
    include_addons?: string[] | null
    include_all_addons?: boolean
    include_database?: boolean
    include_folders?: string[] | null
    name?: string | null
  }
  retention?: HABackupRetentionConfig
  schedule?: {
    days?: HABackupDay[]
    recurrence?: HABackupRecurrence
    time?: string | null
  }
}

export interface HABackupAgentEntry {
  protected: boolean
  size: number
}

export interface HABackupEntry {
  backup_id: string
  date: string
  name: string
  agents: Record<string, HABackupAgentEntry>
  database_included?: boolean
  homeassistant_included?: boolean
  addons?: Array<{ slug: string; name?: string; version?: string }>
  with_automatic_settings?: boolean | null
}

export interface HABackupInfoResponse {
  agent_errors: Record<string, string>
  backups: HABackupEntry[]
  last_attempted_automatic_backup: string | null
  last_completed_automatic_backup: string | null
  next_automatic_backup: string | null
  state: string
}

export interface HABackupApi {
  getConfig: () => Promise<HABackupConfig>
  updateConfig: (update: HABackupConfigUpdate) => Promise<void>
  getAgents: () => Promise<HABackupAgent[]>
  getInfo: () => Promise<HABackupInfoResponse>
  startAutomatic: () => Promise<void>
  deleteBackup: (backupId: string) => Promise<void>
}

export interface HALogbookEvent {
  when: number // Unix timestamp in seconds (from HA logbook/get_events with timestamp=True)
  name?: string
  message?: string
  entity_id?: string
  state?: string
  domain?: string
  context_id?: string
  context_name?: string
  context_message?: string
  context_entity_id?: string
  context_entity_id_name?: string
  context_domain?: string
  context_service?: string
  context_event_type?: string
  context_user_id?: string
}
