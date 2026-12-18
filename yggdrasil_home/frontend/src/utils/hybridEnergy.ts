import { EFFEKTVAKT_RULES, type EntityBindings } from '../config/haEntities'
import type { ConnectionMode, EnergyEngineSnapshot, HAEntityState } from '../types/ha'
import { bindingValue } from './format'

export type EnergyMetricSource = 'ha' | 'hybrid_engine' | 'demo' | 'none'

export interface ResolvedHybridEnergy {
  totalPowerW: number | null
  hourlyEnergyKwh: number | null
  dailyEnergyKwh: number | null
  totalEnergyKwh: number | null
  hourlyForecastKwh: number | null
  sources: {
    hourly: EnergyMetricSource
    daily: EnergyMetricSource
    total: EnergyMetricSource
    forecast: EnergyMetricSource
  }
  usingFallbackEngine: boolean
}

export interface RemainingBudgetStatus {
  remainingKwh: number | null
  exceeded: boolean
  tone: 'emerald' | 'amber' | 'rose' | 'slate'
}

export function localDayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function localHourKey(date: Date): string {
  return `${localDayKey(date)}T${String(date.getHours()).padStart(2, '0')}`
}

/**
 * Computes remaining energy budget in kWh for the current clock hour (limit - hourlyEnergyKwh).
 * Color thresholds: green > 1.5 kWh, amber 0.5–1.5 kWh, red <= 0.5 kWh, exceeded <= 0 kWh.
 */
export function computeRemainingHourBudgetKwh(
  hourlyEnergyKwh: number | null,
  limitKwh = EFFEKTVAKT_RULES.targetTierLimitKw
): RemainingBudgetStatus {
  if (hourlyEnergyKwh === null || !Number.isFinite(hourlyEnergyKwh)) {
    return { remainingKwh: null, exceeded: false, tone: 'slate' }
  }
  const remainingKwh = Number((limitKwh - hourlyEnergyKwh).toFixed(9))
  const exceeded = remainingKwh <= 0
  const tone: RemainingBudgetStatus['tone'] =
    remainingKwh > 1.5 ? 'emerald' : remainingKwh > 0.5 ? 'amber' : 'rose'
  return { remainingKwh, exceeded, tone }
}

/**
 * Resolves energy metrics with strict hybrid priority:
 * 1. Real Home Assistant kWh/Wh sensors always win when bound and valid.
 * 2. When a kWh sensor is absent/unavailable and a W/kW power sensor is bound,
 *    falls back seamlessly to the Node server's atomic Left Riemann-sum engine.
 * 3. Hourly forecast falls back to `hourlyEnergyKwh + (totalPowerW / 1000) * remHours`.
 */
export function resolveHybridEnergy({
  mode,
  bindings,
  states,
  snapshot,
  now,
}: {
  mode: ConnectionMode
  bindings: EntityBindings
  states: Record<string, HAEntityState>
  snapshot: EnergyEngineSnapshot | null
  now: Date
}): ResolvedHybridEnergy {
  const totalPowerW = bindings.totalPower ? bindingValue(states[bindings.totalPower]) : null
  const haHourly = bindings.hourlyEnergyKwh ? bindingValue(states[bindings.hourlyEnergyKwh]) : null
  const haDaily = bindings.dailyEnergyKwh ? bindingValue(states[bindings.dailyEnergyKwh]) : null
  const haTotal = bindings.totalEnergyKwh ? bindingValue(states[bindings.totalEnergyKwh]) : null
  const haForecast = bindings.hourlyForecastKwh ? bindingValue(states[bindings.hourlyForecastKwh]) : null

  if (mode === 'demo') {
    return {
      totalPowerW,
      hourlyEnergyKwh: haHourly,
      dailyEnergyKwh: haDaily,
      totalEnergyKwh: haTotal,
      hourlyForecastKwh: haForecast,
      sources: {
        hourly: haHourly !== null ? 'demo' : 'none',
        daily: haDaily !== null ? 'demo' : 'none',
        total: haTotal !== null ? 'demo' : 'none',
        forecast: haForecast !== null ? 'demo' : 'none',
      },
      usingFallbackEngine: false,
    }
  }

  const engineReady =
    snapshot !== null &&
    Boolean(bindings.totalPower) &&
    snapshot.sourceEntityId === bindings.totalPower &&
    snapshot.sampleCount > 0

  const currentHour = localHourKey(now)
  const currentDay = localDayKey(now)

  let hourlyEnergyKwh: number | null = haHourly
  let hourlySource: EnergyMetricSource = haHourly !== null ? 'ha' : 'none'
  if (hourlyEnergyKwh === null && engineReady) {
    hourlyEnergyKwh = snapshot.hourKey === currentHour ? snapshot.hourlyKwh : 0
    hourlySource = 'hybrid_engine'
  }

  let dailyEnergyKwh: number | null = haDaily
  let dailySource: EnergyMetricSource = haDaily !== null ? 'ha' : 'none'
  if (dailyEnergyKwh === null && engineReady) {
    dailyEnergyKwh = snapshot.dayKey === currentDay ? snapshot.dailyKwh : 0
    dailySource = 'hybrid_engine'
  }

  let totalEnergyKwh: number | null = haTotal
  let totalSource: EnergyMetricSource = haTotal !== null ? 'ha' : 'none'
  if (totalEnergyKwh === null && engineReady) {
    totalEnergyKwh = snapshot.totalKwh
    totalSource = 'hybrid_engine'
  }

  let hourlyForecastKwh: number | null = haForecast
  let forecastSource: EnergyMetricSource = haForecast !== null ? 'ha' : 'none'
  if (hourlyForecastKwh === null && hourlyEnergyKwh !== null && totalPowerW !== null) {
    const elapsedSec = now.getMinutes() * 60 + now.getSeconds()
    const remHours = Math.max(0, 3600 - elapsedSec) / 3600
    hourlyForecastKwh = Number((hourlyEnergyKwh + (Math.max(0, totalPowerW) / 1000) * remHours).toFixed(2))
    forecastSource = 'hybrid_engine'
  }

  const usingFallbackEngine =
    hourlySource === 'hybrid_engine' ||
    dailySource === 'hybrid_engine' ||
    totalSource === 'hybrid_engine' ||
    forecastSource === 'hybrid_engine'

  return {
    totalPowerW,
    hourlyEnergyKwh,
    dailyEnergyKwh,
    totalEnergyKwh,
    hourlyForecastKwh,
    sources: {
      hourly: hourlySource,
      daily: dailySource,
      total: totalSource,
      forecast: forecastSource,
    },
    usingFallbackEngine,
  }
}
