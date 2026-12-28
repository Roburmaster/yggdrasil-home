import type { HAEntityState, HistoryPoint } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import type { HAStructureSnapshot } from './haFloorplanImport'
import { parseNumericState } from './format'

export const MAX_CARD_SENSORS = 6
export const GRAPH_HOURS = [6, 24, 72, 168] as const
export const DEFAULT_GRAPH_HOURS = 24

const NUMERIC_DOMAINS = new Set(['sensor', 'number', 'input_number'])
const CLASS_ORDER = ['temperature', 'humidity', 'atmospheric_pressure', 'pressure', 'carbon_dioxide', 'pm25', 'illuminance', 'power', 'energy']

const unitOf = (entity?: HAEntityState) => String(entity?.attributes.unit_of_measurement ?? '')
const classOf = (entity?: HAEntityState) => String(entity?.attributes.device_class ?? '')
const nameOf = (entity: HAEntityState) => String(entity.attributes.friendly_name ?? entity.entity_id)

/** A sensor that measures a number, also while it is unavailable. */
export function isNumericSensor(entity?: HAEntityState): boolean {
  if (!entity || !NUMERIC_DOMAINS.has(entity.entity_id.split('.')[0])) return false
  if (['date', 'timestamp', 'enum'].includes(classOf(entity))) return false
  return Boolean(unitOf(entity)) || /^-?\d+(\.\d+)?$/.test(entity.state)
}

/** Every entity on a card, in display order. */
export function cardEntityIds(card: DashboardCardConfig): string[] {
  return [...new Set([card.entityId, ...(card.extraEntityIds ?? [])])].filter((id): id is string => Boolean(id))
}

/** As many decimals as the reading needs, without the noise of cheap sensors. */
export function sensorDecimals(state: string, unit: string): number {
  if (['°C', '°F', 'kW', 'kPa', 'm/s'].includes(unit)) return 1
  if (['%', 'W', 'hPa', 'mbar', 'Pa', 'lx', 'ppm', 'V', 'µg/m³'].includes(unit)) return 0
  return Math.min(2, state.split('.')[1]?.length ?? 0)
}

// Validated for color vision deficiency on the card background, in this order.
const COLORS = ['#d95926', '#3987e5', '#199e70', '#c98500', '#d55181', '#9085e9']
const CLASS_COLOR: Record<string, number> = {
  temperature: 0, humidity: 1, moisture: 1, pressure: 2, atmospheric_pressure: 2, illuminance: 3, power: 3, energy: 3,
}

/** Familiar colors for common measurements, and never the same color twice on one card. */
export function sensorColors(entities: (HAEntityState | undefined)[]): string[] {
  const taken = new Set<number>()
  const slots = entities.map(entity => {
    const slot = CLASS_COLOR[classOf(entity)]
    if (slot === undefined || taken.has(slot)) return -1
    taken.add(slot)
    return slot
  })
  return slots.map(slot => {
    if (slot >= 0) return COLORS[slot]
    const free = COLORS.findIndex((_, i) => !taken.has(i))
    taken.add(free)
    return COLORS[Math.max(0, free)]
  })
}

/** The words that every name starts with, such as the device name. */
export function commonName(names: string[]): string {
  if (names.length < 2) return ''
  const words = names.map(name => name.split(/\s+/))
  let count = 0
  while (words.every(list => count < list.length - 1 && list[count].toLowerCase() === words[0][count].toLowerCase())) count++
  return words[0].slice(0, count).join(' ')
}

/** Short names for measurements that share a card. */
export function sensorLabels(entities: HAEntityState[], classNames: Record<string, string>): string[] {
  const names = entities.map(nameOf)
  const shared = commonName(names)
  return entities.map((entity, i) => {
    const deviceClass = classOf(entity)
    const unique = entities.filter(other => classOf(other) === deviceClass).length === 1
    if (unique && Object.hasOwn(classNames, deviceClass)) return classNames[deviceClass]
    return names[i].slice(shared.length).trim() || names[i]
  })
}

/** Other measurements from the same physical device, for quick combining. */
export function siblingSensors(
  entityId: string,
  states: Record<string, HAEntityState>,
  structure: HAStructureSnapshot | null,
): string[] {
  const device = structure?.entities.find(entry => entry.entity_id === entityId)?.device_id
  const stem = (id: string) => id.slice(0, id.lastIndexOf('_') + 1)
  const ids = device
    ? structure!.entities.filter(entry => entry.device_id === device).map(entry => entry.entity_id)
    // Without device information, "sensor.x_temperature" and "sensor.x_humidity" belong together.
    : stem(entityId) ? Object.keys(states).filter(id => stem(id) === stem(entityId)) : []
  const rank = (id: string) => {
    const index = CLASS_ORDER.indexOf(classOf(states[id]))
    return index < 0 ? CLASS_ORDER.length : index
  }
  return ids.filter(id => id !== entityId && isNumericSensor(states[id]))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export function suggestedTitle(
  ids: string[],
  states: Record<string, HAEntityState>,
  structure: HAStructureSnapshot | null,
): string {
  const names = ids.flatMap(id => states[id] ? [nameOf(states[id])] : [])
  if (ids.length < 2) return names[0] ?? ids[0] ?? ''
  const devices = new Set(ids.map(id => structure?.entities.find(entry => entry.entity_id === id)?.device_id))
  const [deviceId] = devices
  const device = devices.size === 1 && deviceId ? structure?.devices.find(entry => entry.id === deviceId) : undefined
  return device?.name_by_user || device?.name || commonName(names) || names[0] || ids[0]
}

export interface StatisticsRow {
  start: number | string
  end: number | string
  mean?: number | null
  state?: number | null
}

/** Recorder averages as readings. NaN marks where a missing period starts. */
export function statisticsPoints(rows: StatisticsRow[]): HistoryPoint[] {
  const time = (value: number | string) => typeof value === 'string' ? Date.parse(value) : value > 1e12 ? value : value * 1000
  const points: HistoryPoint[] = []
  let end: number | null = null
  for (const row of rows) {
    const value = row.mean ?? row.state
    if (typeof value !== 'number') continue
    const ts = time(row.start)
    if (end !== null && ts > end) points.push({ ts: end, value: NaN })
    points.push({ ts, value })
    end = time(row.end)
  }
  return points
}

/**
 * Evenly spaced averages. A sensor only reports changes, so each reading counts until the
 * next one. A NaN reading marks an outage and leaves a gap (null) instead of a made-up line.
 */
export function resample(points: HistoryPoint[], from: number, to: number, count: number): (number | null)[] {
  const size = (to - from) / count
  const sums = new Array<number>(count).fill(0)
  const covered = new Array<number>(count).fill(0)
  points.forEach((point, i) => {
    if (!Number.isFinite(point.value)) return
    const start = Math.max(from, point.ts)
    const end = Math.min(to, points[i + 1]?.ts ?? to)
    if (start >= end) return
    const lastBucket = Math.min(count - 1, Math.floor((end - from) / size))
    for (let bucket = Math.floor((start - from) / size); bucket <= lastBucket; bucket++) {
      const overlap = Math.min(end, from + (bucket + 1) * size) - Math.max(start, from + bucket * size)
      if (overlap <= 0) continue
      sums[bucket] += point.value * overlap
      covered[bucket] += overlap
    }
  })
  return sums.map((sum, i) => covered[i] > 0 ? sum / covered[i] : null)
}

/** The value a sensor showed at a given time, or null if it is unknown. */
export function valueAt(points: HistoryPoint[], ts: number): number | null {
  let found: number | null = null
  for (const point of points) {
    if (point.ts > ts) break
    found = point.value
  }
  return found !== null && Number.isFinite(found) ? found : null
}

/** The stored history followed by the live reading. */
export function withLive(points: HistoryPoint[], entity: HAEntityState | undefined, now: number): HistoryPoint[] {
  const last = points.at(-1)?.ts ?? -Infinity
  const ts = Math.max(last, Math.min(now, Date.parse(entity?.last_updated ?? '') || now))
  return [...points, { ts, value: parseNumericState(entity) ?? NaN }]
}

const ZERO_BASED = new Set(['W', 'kW', 'A', 'VA', 'lx'])
const MIN_SPAN: Record<string, number> = { '°C': 2, '°F': 4, '%': 5, hPa: 4, mbar: 4, V: 5 }

/** A readable value axis that does not blow sensor noise up into mountains. */
export function valueAxis(values: number[], unit: string): { min: number; max: number; ticks: number[]; decimals: number } {
  let min = values.length ? Math.min(...values) : 0
  let max = values.length ? Math.max(...values) : 1
  if (ZERO_BASED.has(unit)) min = Math.min(0, min)
  const missing = (MIN_SPAN[unit] ?? Math.max(Math.abs(max) * 0.02, 0.1)) - (max - min)
  if (missing > 0) {
    if (min !== 0) min -= missing / 2
    max += min !== 0 ? missing / 2 : missing
  }
  const rough = (max - min) / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map(factor => factor * power).find(size => size >= rough * 0.999)!
  const low = Math.floor(min / step + 1e-9)
  const high = Math.ceil(max / step - 1e-9)
  const ticks = Array.from({ length: high - low + 1 }, (_, i) => Number(((low + i) * step).toPrecision(12)))
  return { min: ticks[0], max: ticks.at(-1)!, ticks, decimals: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) }
}
