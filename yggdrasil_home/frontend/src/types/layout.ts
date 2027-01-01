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
  | 'clock'

/** Large animated cards, offered next to the standard styles. */
export type ShowcaseStyle = 'aura' | 'dial' | 'window' | 'turbine' | 'sky' | 'stage' | 'orbit' | 'room'

export type CustomEntityStyle = 'stat' | 'gauge' | 'core' | 'throttle' | 'toggle' | 'climate' | ShowcaseStyle

export type SensorGraph = 'none' | 'small' | 'large'

export type CardWidth = 'half' | 'full'

/** Where a card is on a wide screen: columns and rows from the top left, counted from 0. */
export interface CardPlace { x: number; y: number; w: number; h: number }

/** How a meter is shown: simple arc, living energy core, horizontal throttle, or the last 24 hours as a ring. A clock has digits or hands. */
export type MeterLook = 'arc' | 'core' | 'throttle' | 'day' | 'digital' | 'analog'

export type KpiItem = 'hour' | 'today' | 'voltage' | 'current' | 'cabinet'
export type ClockItem = 'date' | 'weather' | 'forecast' | 'sky' | 'battery' | 'power'
export type CardItem = KpiItem | ClockItem

/** What can be chosen for a built-in card. */
export interface BuiltinCardInput {
  builtinKind: BuiltinCardKind
  width: CardWidth
  customTitle?: string
  /** Missing on cards from before it could be chosen: they keep the look they had. */
  look?: MeterLook
  hiddenItems?: CardItem[]
  /** For Power Now and Hourly Forecast: also show the energy used so far this hour. */
  showHourUse?: boolean
  /** For the clock. Missing: the first weather in the home, and the battery of the device that shows the card. */
  weatherId?: string
  batteryId?: string
}

export interface DashboardCardConfig {
  id: string
  type: 'builtin' | 'entity'
  builtinKind?: BuiltinCardKind
  look?: MeterLook
  hiddenItems?: CardItem[]
  /** For Power Now and Hourly Forecast: also show the energy used so far this hour. */
  showHourUse?: boolean
  /** For the clock. Missing: the first weather in the home, and the battery of the device that shows the card. */
  weatherId?: string
  batteryId?: string
  entityId?: string
  entityStyle?: CustomEntityStyle
  customTitle?: string
  gaugeMax?: number
  /** More entities on the same 'stat' or 'room' card, after entityId. */
  extraEntityIds?: string[]
  graph?: SensorGraph
  graphHours?: number
  /** Compact on/off button for lights: tap toggles, long-press opens a centered detail overlay. */
  compactButton?: boolean
  /** Used until the card has a place, and by versions from before cards could be placed. */
  width: CardWidth
  place?: CardPlace
}

/** What the user chooses for an entity card. */
export type EntityCardInput = Omit<DashboardCardConfig, 'id' | 'type' | 'builtinKind' | 'place'> & {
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
