import { describe, expect, it } from 'vitest'
import { EMPTY_ENTITY_BINDINGS, type EntityBindings } from '../../config/haEntities'
import type { EnergyEngineSnapshot, HAEntityState } from '../../types/ha'
import { computeRemainingHourBudgetKwh, localDayKey, localHourKey, resolveHybridEnergy } from '../hybridEnergy'

function makeState(entity_id: string, state: string, unit_of_measurement?: string): HAEntityState {
  return {
    entity_id,
    state,
    attributes: unit_of_measurement ? { unit_of_measurement } : {},
    last_changed: '2026-06-15T12:00:00Z',
    last_updated: '2026-06-15T12:00:00Z',
  }
}

describe('computeRemainingHourBudgetKwh', () => {
  it('applies exact color thresholds (green > 1.5, amber 0.5-1.5, red <= 0.5, exceeded <= 0)', () => {
    expect(computeRemainingHourBudgetKwh(null, 4.9)).toEqual({ remainingKwh: null, exceeded: false, tone: 'slate' })

    expect(computeRemainingHourBudgetKwh(1.9, 4.9)).toEqual({ remainingKwh: 3.0, exceeded: false, tone: 'emerald' })

    expect(computeRemainingHourBudgetKwh(3.4, 4.9)).toEqual({ remainingKwh: 1.5, exceeded: false, tone: 'amber' })

    const r06 = computeRemainingHourBudgetKwh(4.3, 4.9)
    expect(r06.tone).toBe('amber')
    expect(r06.exceeded).toBe(false)
    expect(r06.remainingKwh).toBeCloseTo(0.6, 6)

    expect(computeRemainingHourBudgetKwh(4.4, 4.9)).toEqual({ remainingKwh: 0.5, exceeded: false, tone: 'rose' })

    expect(computeRemainingHourBudgetKwh(4.9, 4.9)).toEqual({ remainingKwh: 0, exceeded: true, tone: 'rose' })

    const over = computeRemainingHourBudgetKwh(5.3, 4.9)
    expect(over.exceeded).toBe(true)
    expect(over.tone).toBe('rose')
    expect(over.remainingKwh).toBeCloseTo(-0.4, 6)
  })
})

describe('resolveHybridEnergy', () => {
  const now = new Date(2026, 5, 15, 14, 30, 0, 0) // 30 min left in hour => remHours = 0.5

  const snapshot: EnergyEngineSnapshot = {
    schemaVersion: 1,
    revision: 'rev-1',
    updatedAt: now.toISOString(),
    sourceEntityId: 'sensor.main_power',
    hourKey: localHourKey(now),
    dayKey: localDayKey(now),
    hourlyKwh: 2.1,
    dailyKwh: 25.4,
    totalKwh: 412.8,
    lastPowerW: 3000,
    lastSampleMs: now.getTime(),
    sampleCount: 12,
    gapCount: 0,
    hourlyHistory: [],
  }

  it('prefers real HA kWh sensors directly when bound and valid', () => {
    const bindings: EntityBindings = {
      ...EMPTY_ENTITY_BINDINGS,
      totalPower: 'sensor.main_power',
      hourlyEnergyKwh: 'sensor.ha_hourly',
      dailyEnergyKwh: 'sensor.ha_daily',
      totalEnergyKwh: 'sensor.ha_total',
      hourlyForecastKwh: 'sensor.ha_forecast',
    }
    const states: Record<string, HAEntityState> = {
      'sensor.main_power': makeState('sensor.main_power', '3000', 'W'),
      'sensor.ha_hourly': makeState('sensor.ha_hourly', '1.9', 'kWh'),
      'sensor.ha_daily': makeState('sensor.ha_daily', '22.0', 'kWh'),
      'sensor.ha_total': makeState('sensor.ha_total', '900.5', 'kWh'),
      'sensor.ha_forecast': makeState('sensor.ha_forecast', '3.4', 'kWh'),
    }

    const resolved = resolveHybridEnergy({ mode: 'live', bindings, states, snapshot, now })
    expect(resolved.hourlyEnergyKwh).toBe(1.9)
    expect(resolved.dailyEnergyKwh).toBe(22.0)
    expect(resolved.totalEnergyKwh).toBe(900.5)
    expect(resolved.hourlyForecastKwh).toBe(3.4)
    expect(resolved.usingFallbackEngine).toBe(false)
    expect(resolved.sources).toEqual({ hourly: 'ha', daily: 'ha', total: 'ha', forecast: 'ha' })
  })

  it('falls back seamlessly to built-in W->kWh engine when only a W sensor is bound', () => {
    const bindings: EntityBindings = {
      ...EMPTY_ENTITY_BINDINGS,
      totalPower: 'sensor.main_power',
    }
    const states: Record<string, HAEntityState> = {
      'sensor.main_power': makeState('sensor.main_power', '3000', 'W'),
    }

    const resolved = resolveHybridEnergy({ mode: 'live', bindings, states, snapshot, now })
    expect(resolved.hourlyEnergyKwh).toBe(2.1)
    expect(resolved.dailyEnergyKwh).toBe(25.4)
    expect(resolved.totalEnergyKwh).toBe(412.8)
    // Forecast = 2.1 + 3.0 kW * 0.5 h = 3.60 kWh
    expect(resolved.hourlyForecastKwh).toBe(3.6)
    expect(resolved.usingFallbackEngine).toBe(true)
    expect(resolved.sources).toEqual({
      hourly: 'hybrid_engine',
      daily: 'hybrid_engine',
      total: 'hybrid_engine',
      forecast: 'hybrid_engine',
    })
  })

  it('rolls stale snapshot hourKey/dayKey to 0 before the next server tick arrives', () => {
    const bindings: EntityBindings = {
      ...EMPTY_ENTITY_BINDINGS,
      totalPower: 'sensor.main_power',
    }
    const states: Record<string, HAEntityState> = {
      'sensor.main_power': makeState('sensor.main_power', '2000', 'W'),
    }
    const nextDay = new Date(2026, 5, 16, 0, 0, 10, 0)
    const resolved = resolveHybridEnergy({ mode: 'live', bindings, states, snapshot, now: nextDay })
    expect(resolved.hourlyEnergyKwh).toBe(0)
    expect(resolved.dailyEnergyKwh).toBe(0)
    expect(resolved.totalEnergyKwh).toBe(412.8)
  })
})
