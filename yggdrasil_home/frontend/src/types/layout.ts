export type BuiltinCardKind =
  | 'power_gauge'
  | 'forecast_gauge'
  | 'kpi_strip'
  | 'power_chart'
  | 'effektvakt'
  | 'elvia'
  | 'additional_entities'
  | 'consumers_mini'

export type CustomEntityStyle = 'stat' | 'gauge' | 'toggle' | 'climate'

export type SensorGraph = 'none' | 'small' | 'large'

export type CardWidth = 'half' | 'full'

export interface DashboardCardConfig {
  id: string
  type: 'builtin' | 'entity'
  builtinKind?: BuiltinCardKind
  entityId?: string
  entityStyle?: CustomEntityStyle
  customTitle?: string
  gaugeMax?: number
  /** More measurements on the same 'stat' card, after entityId. */
  extraEntityIds?: string[]
  graph?: SensorGraph
  graphHours?: number
  width: CardWidth
}

/** What the user chooses for an entity card. */
export type EntityCardInput = Omit<DashboardCardConfig, 'id' | 'type' | 'builtinKind'> & {
  entityId: string
  entityStyle: CustomEntityStyle
}

export interface DashboardViewConfig {
  id: string
  name: string
  isDefaultOverview?: boolean
  cards: DashboardCardConfig[]
}

export type ActiveTabId = 'consumers' | 'floorplan' | 'vanaheim' | 'heimdall' | 'mimir' | 'activity' | string
