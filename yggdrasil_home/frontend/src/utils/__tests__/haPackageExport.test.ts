import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { generatePeakGuardHaPackage } from '../haPackageExport'

describe('generatePeakGuardHaPackage', () => {
  it('generates valid HA package YAML with energy helpers, peak guard helpers, and Core automations', () => {
    const result = generatePeakGuardHaPackage({
      powerEntityId: 'sensor.demo_main_power',
      climateEntityId: 'climate.demo_heater',
      includeEnergyHelpers: true,
      cutForecastKwh: 4.6,
      cutForecastMinutes: 2,
      cutHourlyKwh: 4.4,
      cutTargetTempC: 10,
      resetForecastKwh: 3.3,
      resetForecastMinutes: 5,
      notifyService: 'notify.notify',
    })

    expect(result.filename).toBe('yggdrasil_peak_guard.yaml')
    expect(result.warnings).toEqual([])

    const parsed = parse(result.yaml) as Record<string, unknown>
    expect(Array.isArray(parsed.sensor)).toBe(true)
    expect(parsed.utility_meter).toBeTruthy()
    expect(Array.isArray(parsed.template)).toBe(true)
    expect(parsed.input_boolean).toHaveProperty('yggdrasil_peak_guard_active')
    expect(parsed.input_number).toHaveProperty('yggdrasil_peak_guard_saved_temp')

    const automations = parsed.automation as Array<Record<string, unknown>>
    expect(automations).toHaveLength(2)
    expect(automations[0].id).toBe('yggdrasil_peak_guard_cut')
    expect(automations[1].id).toBe('yggdrasil_peak_guard_restore')
    expect((automations[0].actions as unknown[]).length).toBe(4) // includes notify
    expect((automations[1].actions as unknown[]).length).toBe(3) // includes notify
  })

  it('omits energy helpers and notify actions when disabled, using existing HA energy entities', () => {
    const result = generatePeakGuardHaPackage({
      powerEntityId: 'sensor.demo_main_power',
      climateEntityId: 'climate.demo_heater',
      includeEnergyHelpers: false,
      hourlyEnergyEntityId: 'sensor.existing_hourly_kwh',
      hourlyForecastEntityId: 'sensor.existing_forecast_kwh',
      cutForecastKwh: 4.6,
      cutForecastMinutes: 2,
      cutHourlyKwh: 4.4,
      cutTargetTempC: 10,
      resetForecastKwh: 3.3,
      resetForecastMinutes: 5,
      notifyService: '',
    })

    const parsed = parse(result.yaml) as Record<string, unknown>
    expect(parsed.sensor).toBeUndefined()
    expect(parsed.utility_meter).toBeUndefined()
    expect(parsed.template).toBeUndefined()

    const automations = parsed.automation as Array<Record<string, unknown>>
    const cutTriggers = automations[0].triggers as Array<Record<string, unknown>>
    expect(cutTriggers[0].entity_id).toBe('sensor.existing_forecast_kwh')
    expect(cutTriggers[1].entity_id).toBe('sensor.existing_hourly_kwh')
    expect((automations[0].actions as unknown[]).length).toBe(3) // no notify
  })

  it('sanitizes invalid entity IDs and prevents YAML injection', () => {
    const result = generatePeakGuardHaPackage({
      powerEntityId: 'sensor.bad\nmalicious: true',
      climateEntityId: 'not_a_climate',
      includeEnergyHelpers: true,
      cutForecastKwh: 4.6,
      cutForecastMinutes: 2,
      cutHourlyKwh: 4.4,
      cutTargetTempC: 10,
      resetForecastKwh: 3.3,
      resetForecastMinutes: 5,
      notifyService: 'script.evil_call',
    })

    expect(result.warnings.length).toBe(3)
    const parsed = parse(result.yaml) as Record<string, unknown>
    expect(parsed.malicious).toBeUndefined()
    const sensors = parsed.sensor as Array<Record<string, unknown>>
    expect(sensors[0].source).toBe('sensor.main_power_meter')
  })
})
