import type { HAAreaRegistryEntry, HAEntityRegistryEntry } from '../utils/haFloorplanImport'
import type { RatatoskApi, RatatoskDevice, ZhaDevice, ZhaPermitEvent } from './types'

// Anonymous demo network. IEEE addresses use the reserved all-zero prefix and never match real hardware.
const ieee = (n: number) => '00:00:00:00:00:00:00:' + n.toString(16).padStart(2, '0')

const AREAS: HAAreaRegistryEntry[] = [
  { area_id: 'demo_living', name: 'Living room' },
  { area_id: 'demo_kitchen', name: 'Kitchen' },
  { area_id: 'demo_hall', name: 'Hallway' },
]

type DemoNode = [number, string, 'Coordinator' | 'Router' | 'EndDevice', string | null, number, Array<[number, number, string]>]
// [ieee suffix, name, type, area, lqi, neighbours: [ieee suffix, lqi, relationship]]
const NODES: DemoNode[] = [
  [1, 'Demo coordinator', 'Coordinator', null, 255, [[2, 230, 'Child'], [3, 190, 'Child'], [4, 120, 'Child']]],
  [2, 'Demo plug living room', 'Router', 'demo_living', 230, [[1, 225, 'Parent'], [3, 160, 'Sibling'], [5, 210, 'Child'], [6, 150, 'Child']]],
  [3, 'Demo plug kitchen', 'Router', 'demo_kitchen', 190, [[1, 185, 'Parent'], [2, 170, 'Sibling'], [7, 90, 'Child'], [8, 200, 'Child']]],
  [4, 'Demo bulb hallway', 'Router', 'demo_hall', 120, [[1, 110, 'Parent'], [9, 60, 'Child']]],
  [5, 'Demo motion sensor', 'EndDevice', 'demo_living', 210, [[2, 205, 'Parent']]],
  [6, 'Demo window sensor', 'EndDevice', 'demo_living', 150, [[2, 140, 'Parent']]],
  [7, 'Demo leak sensor', 'EndDevice', 'demo_kitchen', 90, [[3, 80, 'Parent']]],
  [8, 'Demo button', 'EndDevice', 'demo_kitchen', 200, [[3, 195, 'Parent']]],
  [9, 'Demo door sensor', 'EndDevice', 'demo_hall', 60, [[4, 55, 'Parent']]],
  [10, 'Demo temperature sensor', 'EndDevice', null, 0, []],
]

function createDemo(): RatatoskApi {
  const nowS = Math.floor(Date.now() / 1000)
  const devices: RatatoskDevice[] = NODES.map(([n, name, , area]) => ({
    id: 'demo_device_' + n,
    name,
    name_by_user: null,
    area_id: area,
    manufacturer: 'Demo',
    model: name.replace('Demo ', ''),
    identifiers: [['zha', ieee(n)]],
    // Two devices "joined" recently so the inbox has something to show.
    created_at: n >= 9 ? nowS - (11 - n) * 3600 : nowS - 90 * 86400,
  }))
  const zha: ZhaDevice[] = NODES.map(([n, name, type, area, lqi, neighbors]) => ({
    ieee: ieee(n),
    nwk: '0x' + (n * 0x1111).toString(16).padStart(4, '0'),
    name,
    manufacturer: 'Demo',
    model: name.replace('Demo ', ''),
    device_type: type,
    available: n !== 10,
    lqi: n === 10 ? null : lqi,
    rssi: n === 10 ? null : Math.round(-90 + (lqi / 255) * 55),
    area_id: area,
    device_reg_id: 'demo_device_' + n,
    neighbors: neighbors.map(([m, q, relationship]) => ({
      ieee: ieee(m), lqi: String(q), relationship, device_type: NODES[m - 1][2], depth: '1',
    })),
  }))
  const entities: HAEntityRegistryEntry[] = devices.map((d, i) => ({ entity_id: 'sensor.demo_ratatosk_' + (i + 1), device_id: d.id }))
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach(fn => fn())
  let joined = 0

  return {
    demo: true,
    listDevices: async () => devices.map(d => ({ ...d })),
    listAreas: async () => AREAS,
    listEntities: async () => entities,
    watchRegistry: async onChange => {
      listeners.add(onChange)
      return async () => { listeners.delete(onChange) }
    },
    updateDevice: async (deviceId, update) => {
      const device = devices.find(d => d.id === deviceId)
      if (!device) throw new Error('Unknown device')
      Object.assign(device, update)
      changed()
    },
    zhaDevices: async () => zha.map(d => ({ ...d, neighbors: d.neighbors?.map(x => ({ ...x })) })),
    zhaScan: () => new Promise(resolve => setTimeout(resolve, 1200)),
    zhaPermit: async (duration, via, onEvent) => {
      const timers: ReturnType<typeof setTimeout>[] = []
      if (duration > 0) {
        const n = 20 + ++joined
        const info = { ieee: ieee(n), nwk: '0x' + (n * 0x0101).toString(16) }
        const parent = via ? zha.find(d => d.ieee === via) ?? zha[0] : zha[1]
        const send = (event: ZhaPermitEvent, ms: number) => timers.push(setTimeout(() => onEvent(event), ms))
        send({ type: 'device_joined', device_info: info }, 2500)
        send({ type: 'raw_device_initialized', device_info: { ...info, manufacturer: 'Demo', model: 'New sensor' } }, 4000)
        timers.push(setTimeout(() => {
          const id = 'demo_device_' + n
          const name = 'Demo new sensor ' + joined
          devices.push({ id, name, manufacturer: 'Demo', model: 'New sensor', identifiers: [['zha', info.ieee]],
            area_id: null, created_at: Math.floor(Date.now() / 1000) })
          zha.push({ ieee: info.ieee, nwk: info.nwk, name, manufacturer: 'Demo', model: 'New sensor', device_type: 'EndDevice',
            available: true, lqi: 180, rssi: -60, device_reg_id: id,
            neighbors: [{ ieee: parent.ieee, lqi: '175', relationship: 'Parent' }] })
          onEvent({ type: 'device_fully_initialized', device_info: { ...info, name, manufacturer: 'Demo', model: 'New sensor', device_reg_id: id } })
          changed()
        }, 6000))
      }
      return async () => { timers.forEach(clearTimeout) }
    },
    deviceUrl: () => null,
  }
}

let instance: RatatoskApi | null = null
export function demoRatatosk(): RatatoskApi {
  return (instance ??= createDemo())
}
