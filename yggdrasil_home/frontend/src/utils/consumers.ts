import { EXCLUDED_ENTITY_PATTERNS, type EntityBindings } from '../config/haEntities'
import type { HAEntityState } from '../types/ha'
import { bindingValue, parseNumericState } from './format'

export const CONSUMER_PALETTE = [
  '#f59e0b', // Amber
  '#22d3ee', // Cyan
  '#a855f7', // Violet
  '#10b981', // Emerald
  '#ec4899', // Pink
  '#3b82f6', // Blue
  '#f97316', // Orange
  '#14b8a6', // Teal
] as const

export interface PowerConsumerItem {
  entityId: string
  name: string
  watts: number
  sharePct: number
  kwhPerHour: number
  color: string
  isActive: boolean
  linkedControl?: {
    entityId: string
    domain: 'climate' | 'switch' | 'light'
    isOn: boolean
    extraLabel?: string
  }
}

export interface UnmeteredActiveDevice {
  entityId: string
  name: string
  domain: 'climate' | 'switch'
  state: string
  hvacAction?: string
  currentTemp?: number
  targetTemp?: number
}

export interface PowerBreakdown {
  totalMeterW: number | null
  measuredSumW: number
  unmeasuredW: number
  coveragePct: number
  activeCount: number
  consumers: PowerConsumerItem[]
  unmeteredActive: UnmeteredActiveDevice[]
}

function stripPowerSuffix(objectId: string): string {
  return objectId
    .replace(/_(effekt|power|watt|watts|active_power|forbruk_w|current_consumption)$/i, '')
    .trim()
}

function findLinkedControl(
  powerEntityId: string,
  states: Record<string, HAEntityState>,
  bindings?: EntityBindings
): PowerConsumerItem['linkedControl'] {
  if (bindings?.primaryClimatePower && powerEntityId === bindings.primaryClimatePower && bindings.primaryClimate) {
    const c = states[bindings.primaryClimate]
    if (c) {
      const temp = typeof c.attributes.current_temperature === 'number' ? c.attributes.current_temperature : null
      const target = typeof c.attributes.temperature === 'number' ? c.attributes.temperature : null
      return {
        entityId: c.entity_id,
        domain: 'climate',
        isOn: c.state !== 'off',
        extraLabel:
          temp !== null && target !== null ? `${temp.toFixed(1)}° → ${target.toFixed(1)}°` : undefined,
      }
    }
  }

  const objId = powerEntityId.split('.')[1] ?? ''
  const base = stripPowerSuffix(objId)
  if (!base) return undefined

  for (const domain of ['climate', 'switch', 'light'] as const) {
    const candidate = states[`${domain}.${base}`]
    if (candidate) {
      return {
        entityId: candidate.entity_id,
        domain,
        isOn: candidate.state !== 'off' && candidate.state !== 'unavailable',
      }
    }
  }
  return undefined
}

export function buildPowerBreakdown(
  states: Record<string, HAEntityState>,
  bindings?: EntityBindings
): PowerBreakdown {
  const mainPowerId = bindings?.totalPower ?? ''
  const totalMeterW = mainPowerId ? bindingValue(states[mainPowerId]) : null
  const rawConsumers: Array<{
    entityId: string
    name: string
    watts: number
    linkedControl?: PowerConsumerItem['linkedControl']
  }> = []

  const linkedControlIds = new Set<string>()

  for (const entity of Object.values(states)) {
    const id = entity.entity_id
    if (mainPowerId && id === mainPowerId) continue
    if (!id.startsWith('sensor.')) continue
    if (EXCLUDED_ENTITY_PATTERNS.some((re) => re.test(id))) continue

    const unit = String(entity.attributes.unit_of_measurement ?? '')
    const deviceClass = String(entity.attributes.device_class ?? '').toLowerCase()
    const isPower = unit === 'W' || unit === 'kW' || deviceClass === 'power'
    if (!isPower) continue

    const val = parseNumericState(entity)
    if (val === null || val < 0) continue

    const watts = unit === 'kW' ? Math.round(val * 1000) : Math.round(val)
    const name = String(entity.attributes.friendly_name ?? id)
      .replace(/\s+(effekt|power)$/i, '')
      .trim()

    const linkedControl = findLinkedControl(id, states, bindings)
    if (linkedControl) linkedControlIds.add(linkedControl.entityId)

    rawConsumers.push({ entityId: id, name, watts, linkedControl })
  }

  rawConsumers.sort((a, b) => b.watts - a.watts)

  const measuredSumW = rawConsumers.reduce((sum, c) => sum + c.watts, 0)
  const denominator = totalMeterW !== null && totalMeterW > 0 ? Math.max(totalMeterW, measuredSumW) : measuredSumW
  const unmeasuredW = totalMeterW !== null ? Math.max(0, Math.round(totalMeterW - measuredSumW)) : 0
  const coveragePct =
    totalMeterW !== null && totalMeterW > 0 ? Math.min(100, (measuredSumW / totalMeterW) * 100) : 0

  const consumers: PowerConsumerItem[] = rawConsumers.map((item, idx) => ({
    ...item,
    sharePct: denominator > 0 ? (item.watts / denominator) * 100 : 0,
    kwhPerHour: item.watts / 1000,
    color: CONSUMER_PALETTE[idx % CONSUMER_PALETTE.length],
    isActive: item.watts >= 5,
  }))

  // Finn aktive varme- og bryterenheter som IKKE har wattmåler
  const unmeteredActive: UnmeteredActiveDevice[] = []
  for (const entity of Object.values(states)) {
    const id = entity.entity_id
    if (linkedControlIds.has(id)) continue

    if (id.startsWith('climate.') && entity.state !== 'unavailable' && entity.state !== 'unknown') {
      unmeteredActive.push({
        entityId: id,
        name: String(entity.attributes.friendly_name ?? id),
        domain: 'climate',
        state: entity.state,
        hvacAction: entity.attributes.hvac_action ? String(entity.attributes.hvac_action) : undefined,
        currentTemp:
          typeof entity.attributes.current_temperature === 'number'
            ? entity.attributes.current_temperature
            : undefined,
        targetTemp:
          typeof entity.attributes.temperature === 'number' ? entity.attributes.temperature : undefined,
      })
    } else if (id.startsWith('switch.') && entity.state === 'on') {
      unmeteredActive.push({
        entityId: id,
        name: String(entity.attributes.friendly_name ?? id),
        domain: 'switch',
        state: entity.state,
      })
    }
  }

  return {
    totalMeterW,
    measuredSumW,
    unmeasuredW,
    coveragePct,
    activeCount: consumers.filter((c) => c.isActive).length,
    consumers,
    unmeteredActive,
  }
}
