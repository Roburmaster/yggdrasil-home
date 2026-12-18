import { EXCLUDED_ENTITY_PATTERNS, type EntityBindings } from '../config/haEntities'
import type { DiscoveredPowerEntity, HAEntityState } from '../types/ha'

export function parseNumericState(entity?: HAEntityState): number | null {
  if (!entity) return null
  if (entity.state === 'unavailable' || entity.state === 'unknown' || entity.state === '') {
    return null
  }
  const n = Number.parseFloat(entity.state)
  return Number.isFinite(n) ? n : null
}

// Dashboard and history use watts and kilowatt-hours. Custom cards keep native units.
export function bindingValue(entity?: HAEntityState): number | null {
  const value = parseNumericState(entity)
  if (value === null) return null
  const unit = entity?.attributes.unit_of_measurement
  return unit === 'kW' ? value * 1000 : unit === 'Wh' ? value / 1000 : value
}

export function formatNumberNb(value: number | null, decimals = 0, locale = 'nb-NO'): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

export function formatTimeShort(ts: number | string | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function formatTimeWithSeconds(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`
}

export function secondsSince(isoTimestamp?: string, nowMs = Date.now()): number | null {
  if (!isoTimestamp) return null
  const parsed = Date.parse(isoTimestamp)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.floor((nowMs - parsed) / 1000))
}

const POWER_DEVICE_CLASSES = new Set(['power', 'energy', 'voltage', 'current', 'apparent_power', 'power_factor'])
const POWER_UNITS = new Set(['W', 'kW', 'kWh', 'Wh', 'V', 'A'])

/**
 * Finner øvrige strøm-, energi- og varme-entiteter i HA (utenom hovedentitetene
 * og de eksplisitt ekskluderte Eva-sensorene).
 */
export function discoverAdditionalPowerEntities(
  states: Record<string, HAEntityState>,
  bindings?: EntityBindings
): DiscoveredPowerEntity[] {
  const result: DiscoveredPowerEntity[] = []
  const primarySet = new Set<string>(
    bindings ? Object.values(bindings).filter((v): v is string => Boolean(v)) : []
  )

  for (const entity of Object.values(states)) {
    const id = entity.entity_id
    if (primarySet.has(id)) continue
    if (EXCLUDED_ENTITY_PATTERNS.some((re) => re.test(id))) continue

    const domain = id.split('.')[0] ?? ''
    const deviceClass = String(entity.attributes.device_class ?? '').toLowerCase()
    const unit = String(entity.attributes.unit_of_measurement ?? '')

    const isPowerSensor =
      domain === 'sensor' && (POWER_DEVICE_CLASSES.has(deviceClass) || POWER_UNITS.has(unit))
    const isClimate = domain === 'climate'

    if (!isPowerSensor && !isClimate) continue

    const friendlyName = String(entity.attributes.friendly_name ?? id)
    const numericValue = isClimate
      ? typeof entity.attributes.current_temperature === 'number'
        ? entity.attributes.current_temperature
        : null
      : parseNumericState(entity)

    result.push({
      entityId: id,
      name: friendlyName,
      domain,
      deviceClass: isClimate ? 'climate' : deviceClass || unit.toLowerCase(),
      state: entity.state,
      numericValue,
      unit: isClimate ? '°C' : unit,
      lastUpdated: entity.last_updated,
    })
  }

  return result.sort((a, b) => {
    // Sorter klima og effekt (W) øverst
    const score = (e: DiscoveredPowerEntity) => {
      if (e.domain === 'climate') return 0
      if (e.unit === 'W' || e.unit === 'kW') return 1
      if (e.unit === 'kWh') return 2
      if (e.unit === 'A') return 3
      return 4
    }
    const diff = score(a) - score(b)
    if (diff !== 0) return diff
    return a.name.localeCompare(b.name, 'nb')
  })
}
