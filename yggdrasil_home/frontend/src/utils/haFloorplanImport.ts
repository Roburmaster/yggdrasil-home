import { EXCLUDED_ENTITY_PATTERNS } from '../config/haEntities'
import type { FloorplanFloor, FloorplanNode, FloorplanNodeIcon, FloorplanRoom, FloorplanState } from '../types/floorplan'
import type { HAEntityState } from '../types/ha'
import { rectToPolygon } from './geometry'

export interface HAFloorRegistryEntry {
  floor_id: string
  name: string
  level: number | null
  icon?: string | null
}

export interface HAAreaRegistryEntry {
  area_id: string
  name: string
  floor_id?: string | null
}

export interface HADeviceRegistryEntry {
  id: string
  name?: string | null
  name_by_user?: string | null
  area_id?: string | null
}

export interface HAEntityRegistryEntry {
  entity_id: string
  device_id?: string | null
  area_id?: string | null
  disabled_by?: string | null
}

export interface HAStructureSnapshot {
  floors: HAFloorRegistryEntry[]
  areas: HAAreaRegistryEntry[]
  devices: HADeviceRegistryEntry[]
  entities: HAEntityRegistryEntry[]
}

const ROOM_COLORS = ['#22d3ee', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#3b82f6', '#14b8a6', '#f97316']

function guessIcon(entityId: string, state?: HAEntityState): FloorplanNodeIcon {
  const id = entityId.toLowerCase()
  const dc = String(state?.attributes.device_class ?? '').toLowerCase()
  if (id.startsWith('climate.') || id.includes('ovn') || id.includes('heater')) return 'heater'
  if (id.startsWith('light.')) return 'light'
  if (dc === 'temperature' || id.includes('temp')) return 'thermostat'
  if (id.startsWith('switch.') || id.includes('plug')) return 'plug'
  if (dc === 'power' || id.includes('effekt') || id.includes('power')) return 'meter'
  return 'sensor'
}

function makeShortLabel(name: string): string {
  const cleaned = name.trim()
  if (cleaned.length <= 10) return cleaned
  return `${cleaned.slice(0, 9).trim()}…`
}

/**
 * Bygger automatisk et redigerbart fleretasjes 2D/3D-hus basert på brukerens
 * EKTE Etasjer, Områder (rom) og tilknyttede enheter fra Home Assistant-registrene.
 */
export function buildFloorplanFromHaStructure(
  structure: HAStructureSnapshot,
  states: Record<string, HAEntityState>,
  mainPowerEntityId: string
): FloorplanState {
  const deviceAreaMap = new Map<string, string>()
  for (const dev of structure.devices) {
    if (dev.id && dev.area_id) deviceAreaMap.set(dev.id, dev.area_id)
  }

  // Samle relevante entiteter per HA-område
  const entitiesByArea = new Map<string, HAEntityState[]>()
  for (const entry of structure.entities) {
    if (entry.disabled_by) continue
    if (EXCLUDED_ENTITY_PATTERNS.some((re) => re.test(entry.entity_id))) continue
    const st = states[entry.entity_id]
    if (!st) continue

    const areaId = entry.area_id || (entry.device_id ? deviceAreaMap.get(entry.device_id) : undefined)
    if (!areaId) continue

    const domain = entry.entity_id.split('.')[0] ?? ''
    const unit = String(st.attributes.unit_of_measurement ?? '')
    const dc = String(st.attributes.device_class ?? '').toLowerCase()
    const isInteresting =
      entry.entity_id === mainPowerEntityId ||
      domain === 'climate' ||
      domain === 'light' ||
      domain === 'switch' ||
      (domain === 'sensor' && (unit === 'W' || unit === 'kW' || dc === 'power' || dc === 'temperature'))

    if (!isInteresting) continue

    const list = entitiesByArea.get(areaId) ?? []
    list.push(st)
    entitiesByArea.set(areaId, list)
  }

  // Sorter etasjer etter nivå (Kjeller -> 1. etasje -> 2. etasje)
  const sortedHaFloors = [...structure.floors].sort((a, b) => (a.level ?? 0) - (b.level ?? 0))

  // Grupper områder per etasje (områder uten etasje legges på første etasje)
  const floorBuckets: Array<{ id: string; name: string; areas: HAAreaRegistryEntry[] }> =
    sortedHaFloors.length > 0
      ? sortedHaFloors.map((f) => ({
          id: `ha-floor-${f.floor_id}`,
          name: f.name,
          areas: structure.areas.filter((a) => a.floor_id === f.floor_id),
        }))
      : [{ id: 'floor-1', name: '1. etasje', areas: [...structure.areas] }]

  // Legg eventuelle områder uten floor_id til første etasje
  if (sortedHaFloors.length > 0) {
    const unassigned = structure.areas.filter((a) => !a.floor_id)
    if (unassigned.length > 0) {
      floorBuckets[0].areas.push(...unassigned)
    }
  }

  // Filtrer ut tomme etasjer med mindre alle er tomme
  const nonEmptyBuckets = floorBuckets.filter((b) => b.areas.length > 0)
  const finalBuckets =
    nonEmptyBuckets.length > 0
      ? nonEmptyBuckets
      : [{ id: 'floor-1', name: '1. etasje', areas: [] as HAAreaRegistryEntry[] }]

  let hubPlaced = false

  const floors: FloorplanFloor[] = finalBuckets.map((bucket) => {
    const areaCount = bucket.areas.length
    const cols = areaCount <= 1 ? 1 : areaCount <= 4 ? 2 : 3
    const rows = Math.max(1, Math.ceil(areaCount / cols))
    const marginX = 4
    const marginY = 8
    const gap = 2.5
    const cellW = (100 - marginX * 2 - gap * (cols - 1)) / cols
    const cellH = (100 - marginY * 2 - gap * (rows - 1)) / rows

    const rooms: FloorplanRoom[] = []
    const nodes: FloorplanNode[] = []

    bucket.areas.forEach((area, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const rx = Number((marginX + col * (cellW + gap)).toFixed(2))
      const ry = Number((marginY + row * (cellH + gap)).toFixed(2))
      const rw = Number(cellW.toFixed(2))
      const rh = Number(cellH.toFixed(2))

      rooms.push({
        id: `ha-area-${area.area_id}`,
        name: area.name,
        points: rectToPolygon(rx, ry, rw, rh),
        color: ROOM_COLORS[idx % ROOM_COLORS.length],
      })

      // Plasser inntil 3 viktigste enheter i rommet (prioriter hovedmåler, effekt, klima, lys, temp)
      const candidates = entitiesByArea.get(area.area_id) ?? []
      const priority = (st: HAEntityState) => {
        if (st.entity_id === mainPowerEntityId) return 0
        const u = String(st.attributes.unit_of_measurement ?? '')
        if (u === 'W' || u === 'kW') return 1
        if (st.entity_id.startsWith('climate.')) return 2
        if (st.entity_id.startsWith('light.')) return 3
        if (st.entity_id.startsWith('switch.')) return 4
        return 5
      }

      const chosen = [...candidates].sort((a, b) => priority(a) - priority(b)).slice(0, 3)

      chosen.forEach((st, nIdx) => {
        const isMain = st.entity_id === mainPowerEntityId
        if (isMain) hubPlaced = true

        const fn = String(st.attributes.friendly_name ?? st.entity_id)
        const baseObj = st.entity_id.replace(/^sensor\./, '').replace(/_(effekt|power|watt)$/i, '')
        const siblingControl =
          st.entity_id.startsWith('climate.') || st.entity_id.startsWith('light.') || st.entity_id.startsWith('switch.')
            ? st.entity_id
            : states[`climate.${baseObj}`]?.entity_id ?? states[`switch.${baseObj}`]?.entity_id

        const nx = rx + rw * ((nIdx + 1) / (chosen.length + 1))
        const ny = ry + rh * (nIdx % 2 === 0 ? 0.52 : 0.72)

        nodes.push({
          id: `ha-node-${st.entity_id.replace(/[^a-z0-9]/gi, '_')}`,
          label: fn,
          shortLabel: makeShortLabel(fn),
          scale: isMain ? 1.05 : 0.9,
          entityId: st.entity_id,
          linkedControlEntityId: siblingControl,
          icon: isMain ? 'meter' : guessIcon(st.entity_id, st),
          isHub: isMain,
          x: Number(nx.toFixed(2)),
          y: Number(ny.toFixed(2)),
        })
      })
    })

    return {
      id: bucket.id,
      name: bucket.name,
      widthM: 12.0,
      heightM: 7.5,
      rooms,
      nodes,
      background: null,
      showStarterRoomsOverImage: true,
    }
  })

  // Hvis hovedmåleren ikke lå i et HA-område, plasser den pent øverst til venstre på 1. etasje
  if (mainPowerEntityId && !hubPlaced && states[mainPowerEntityId] && floors.length > 0) {
    const st = states[mainPowerEntityId]
    const fn = String(st.attributes.friendly_name ?? mainPowerEntityId)
    floors[0].nodes.unshift({
      id: 'ha-node-main-hub',
      label: fn,
      shortLabel: makeShortLabel(fn),
      scale: 1.05,
      entityId: mainPowerEntityId,
      icon: 'meter',
      isHub: true,
      x: 10,
      y: 16,
    })
  }

  return {
    floors,
    activeFloorId: floors[0].id,
    globalNodeScale: 0.88,
    roof: {
      type: 'gable',
      pitchDeg: 26,
      direction: 0,
      heightOffsetPx: 56,
    },
  }
}
