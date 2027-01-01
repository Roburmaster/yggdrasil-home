export type BuiltinCardKind =
  | 'power_gauge'
  | 'power_throttle'
  | 'forecast_gauge'
  | 'kpi_strip'
  | 'power_chart'
  | 'effektvakt'
  | 'elvia'
  | 'additional_entities'
  | 'consumers_mini'

/** Large animated cards, offered next to the standard styles. */
export type ShowcaseStyle = 'aura' | 'dial' | 'window' | 'turbine' | 'sky' | 'stage' | 'orbit' | 'room'

export type CustomEntityStyle = 'stat' | 'gauge' | 'core' | 'throttle' | 'toggle' | 'climate' | ShowcaseStyle

export type SensorGraph = 'none' | 'small' | 'large'

export type CardWidth = 'half' | 'full'

/** How a meter is shown: simple arc, living energy core, horizontal throttle, or the last 24 hours as a ring. */
export type MeterLook = 'arc' | 'core' | 'throttle' | 'day'

export type KpiItem = 'hour' | 'today' | 'voltage' | 'current' | 'cabinet'

/** What can be chosen for a built-in card. */
export interface BuiltinCardInput {
  builtinKind: BuiltinCardKind
  width: CardWidth
  customTitle?: string
  /** Missing on cards from before it could be chosen: they keep the look they had. */
  look?: MeterLook
  hiddenItems?: KpiItem[]
}

export interface DashboardCardConfig {
  id: string
  type: 'builtin' | 'entity'
  builtinKind?: BuiltinCardKind
  look?: MeterLook
  hiddenItems?: KpiItem[]
  entityId?: string
  entityStyle?: CustomEntityStyle
  customTitle?: string
  gaugeMax?: number
  /** More entities on the same 'stat' or 'room' card, after entityId. */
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
  /** Set by the server for limited clients: `cards` is empty until the view is opened with its PIN. */
  locked?: boolean
  cards: DashboardCardConfig[]
}

export type ActiveTabId = 'consumers' | 'floorplan' | 'vanaheim' | 'heimdall' | 'mimir' | 'activity' | string
