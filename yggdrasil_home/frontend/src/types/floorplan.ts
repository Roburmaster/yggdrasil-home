import type { Point2D } from '../utils/geometry'

export type FloorplanNodeIcon =
  | 'meter'
  | 'heater'
  | 'plug'
  | 'light'
  | 'thermostat'
  | 'boiler'
  | 'sensor'
  | 'router'

export interface FloorplanRoom {
  id: string
  name: string
  // Faktisk romform som polygon-hjørner i prosent (0–100) av kartflaten
  points: Point2D[]
  color: string
}

export interface FloorplanNode {
  id: string
  label: string
  shortLabel?: string // Kort visningsnavn på kartet (fullt navn vises på mouseover)
  scale?: number // Individuell størrelse (0.6 – 1.6, standard 1)
  entityId: string // Primær effekt- eller tilstandsentitet
  linkedControlEntityId?: string // Valgfri climate/switch for styring + temperatur
  icon: FloorplanNodeIcon
  isHub?: boolean // True for hovedmåler (Eva Meter Reader) som strømpulser strømmer fra
  x: number // 0–100 (%)
  y: number // 0–100 (%)
}

export interface FloorplanBackground {
  dataUrl: string
  fileName: string
  opacity: number // 0.1–1.0
  blueprintFilter: boolean // Gjør lyse plantegninger mørke/cyan
}

export interface FloorplanFloor {
  id: string
  name: string
  widthM: number // Reell bredde på etasjekartet i meter (for m²-beregning)
  heightM: number // Reell dybde på etasjekartet i meter
  rooms: FloorplanRoom[]
  nodes: FloorplanNode[]
  background: FloorplanBackground | null
  showStarterRoomsOverImage: boolean
}

export type RoofType = 'gable' | 'shed' | 'flat' | 'hip' | 'none'

export interface RoofConfig {
  type: RoofType
  pitchDeg: number // Takvinkel i grader (6 – 45)
  direction: 0 | 1 | 2 | 3 // Retning (0/2 = langsgående/foran-bak, 1/3 = tvers/venstre-høyre)
  heightOffsetPx: number // Avstand over øverste etasje (20 – 130)
}

export interface FloorplanState {
  floors: FloorplanFloor[]
  activeFloorId: string
  globalNodeScale: number // Global størrelsesfaktor for alle enheter (0.55 – 1.45)
  roof: RoofConfig
}
