import type {
  HAAreaRegistryEntry,
  HADeviceRegistryEntry,
  HAEntityRegistryEntry,
} from '../utils/haFloorplanImport'

/** Device registry entry with the optional fields Ratatosk reads (all HA versions differ). */
export interface RatatoskDevice extends HADeviceRegistryEntry {
  manufacturer?: string | null
  model?: string | null
  identifiers?: Array<[string, string] | string[]>
  via_device_id?: string | null
  /** HA 2026.9+: non-null only on child devices, which inherit area from their parent. */
  parent_device_id?: string | null
  disabled_by?: string | null
  entry_type?: string | null
  /** Seconds since epoch (HA 2024.11+). Missing on older Home Assistant versions. */
  created_at?: number | null
}

export interface ZhaNeighbor {
  ieee: string
  nwk?: string
  lqi?: number | string | null
  depth?: number | string | null
  relationship?: string | null
  device_type?: string | null
}

export interface ZhaDevice {
  ieee: string
  nwk?: string | number | null
  name?: string | null
  user_given_name?: string | null
  manufacturer?: string | null
  model?: string | null
  device_type?: string | null
  power_source?: string | null
  available?: boolean
  lqi?: number | string | null
  rssi?: number | string | null
  last_seen?: string | null
  area_id?: string | null
  device_reg_id?: string | null
  neighbors?: ZhaNeighbor[]
}

/** One message streamed by `zha/devices/permit` while the network is open for joining. */
export interface ZhaPermitEvent {
  type?: string
  device_info?: {
    ieee?: string
    nwk?: string | number
    name?: string | null
    user_given_name?: string | null
    manufacturer?: string | null
    model?: string | null
    device_reg_id?: string | null
  }
}

export type Unsubscribe = () => Promise<void>

/** Everything Ratatosk needs from Home Assistant. Only offered outside paired tablets. */
export interface RatatoskApi {
  demo: boolean
  listDevices(): Promise<RatatoskDevice[]>
  listAreas(): Promise<HAAreaRegistryEntry[]>
  listEntities(): Promise<HAEntityRegistryEntry[]>
  /** Calls onChange whenever the device or entity registry changes. */
  watchRegistry(onChange: () => void): Promise<Unsubscribe>
  updateDevice(deviceId: string, update: { name_by_user?: string | null; area_id?: string | null }): Promise<void>
  zhaDevices(): Promise<ZhaDevice[]>
  zhaScan(): Promise<void>
  /** Opens the Zigbee network for joining. `ieee` limits joining to one router or the coordinator. */
  zhaPermit(duration: number, ieee: string | undefined, onEvent: (event: ZhaPermitEvent) => void): Promise<Unsubscribe>
  /** Optional link to the device page in Home Assistant. */
  deviceUrl?(deviceId: string): string | null
}

export interface RatatoskStored {
  /** Seconds since epoch. Devices created after this are new. */
  acknowledgedAt: number
  /** New devices the user dismissed one by one since acknowledgedAt. */
  dismissed: string[]
}
