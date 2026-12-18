import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  deadline,
  detectPeakGuardConflict,
  deviceIssue,
  eligible,
  preview,
  reading,
  ready,
  replay,
  suggestMeasuredWatts,
  suspiciousEnergySensor,
  validPlan,
  type Plan,
} from '../loadPlan'
import { loadPackage } from '../loadPackage'
import { generatePeakGuardHaPackage } from '../haPackageExport'
import { EMPTY_ENTITY_BINDINGS } from '../../config/haEntities'

const now = new Date(2026, 0, 1, 10, 30)
const heat = { id: 'climate.demo_heat', watts: 1000, minutes: 15, floor: 16, approved: false }
const flex = { ...heat, id: 'switch.demo_load', approved: true }
const plan: Plan = { limit: 4.9, power: 'sensor.demo_power', energy: 'sensor.demo_hour', loads: [heat, flex] }
function entity(id: string, state: string, unit = '', age = 0, extraAttrs: Record<string, unknown> = {}) {
  const iso = new Date(now.getTime() - age).toISOString()
  return { entity_id: id, state, last_changed: iso, last_updated: iso,
    attributes: { unit_of_measurement: unit, current_temperature: 20, temperature: 22, hvac_action: 'heating', ...extraAttrs } }
}
const states = {
  [plan.power]: entity(plan.power, '6000', 'W'),
  [plan.energy]: entity(plan.energy, '2600', 'Wh'),
  [heat.id]: entity(heat.id, 'heat'),
  [flex.id]: entity(flex.id, 'on'),
}

describe('multi-load planning', () => {
  it('computes the remaining reduction and picks the first eligible load', () => {
    expect(preview(plan, states, now)).toMatchObject({ forecast: 5.6, required: 1400, next: heat })
    expect(preview({ ...plan, loads: [flex, heat] }, states, now)?.next).toEqual(flex)
    expect(preview(plan, { ...states, [heat.id]: entity(heat.id, 'off') }, now)?.next).toEqual(flex)
    expect(preview(plan, { ...states, [plan.power]: entity(plan.power, '4.6', 'kW') }, now)?.required).toBe(0)
    expect(preview(plan, { ...states, [plan.power]: entity(plan.power, '-100', 'W') }, now)?.required).toBe(0)
  })
  it('fails closed on missing, stale or invalid readings while tolerating minor clock skew and quiet hourly energy', () => {
    expect(preview(plan, {}, now)).toBeNull()
    for (const e of [
      entity(plan.power, 'unknown', 'W'),
      entity(plan.power, '42', 'V'),
      entity(plan.power, '5', 'kW', 300001),
      entity(plan.power, '5', 'kW', -60001),
    ]) {
      expect(reading(e, true, now.getTime())).toBeNull()
    }
    expect(reading(entity(plan.power, '5', 'kW', -30000), true, now.getTime())).toBe(5)
    expect(reading(entity(plan.energy, '1.2', 'kWh', 1800000), false, now.getTime())).toBe(1.2)
    expect(reading(entity(plan.energy, '1.2', 'kWh', 3600001), false, now.getTime())).toBeNull()
    expect(reading(entity(plan.energy, '-1', 'Wh'), false, now.getTime())).toBeNull()
  })
  it('detects device issues, suspicious energy sensors, measured watts and Peak Guard conflicts', () => {
    expect(deviceIssue(heat, states[heat.id])).toBeNull()
    expect(deviceIssue(heat, entity(heat.id, 'unavailable'))).toBe('missing')
    expect(deviceIssue(heat, entity(heat.id, 'auto'))).toBe('state')
    expect(deviceIssue(heat, entity(heat.id, 'heat', '', 0, { min_temp: 18 }))).toBe('min_temp')
    expect(suspiciousEnergySensor('sensor.demo_total_energy', entity('sensor.demo_total_energy', '1420', 'kWh'), 4.9)).toBe(true)
    expect(suspiciousEnergySensor(plan.energy, states[plan.energy], 4.9)).toBe(false)
    const withPower = { ...states, 'sensor.demo_heat_power': entity('sensor.demo_heat_power', '1.45', 'kW') }
    expect(suggestMeasuredWatts(heat.id, withPower, EMPTY_ENTITY_BINDINGS)).toBe(1450)
    expect(detectPeakGuardConflict(plan, states, EMPTY_ENTITY_BINDINGS)).toBe(false)
    expect(detectPeakGuardConflict(plan, { ...states, 'automation.yggdrasil_peak_guard_cut': entity('automation.yggdrasil_peak_guard_cut', 'on') }, EMPTY_ENTITY_BINDINGS)).toBe(true)
  })
  it('respects comfort, manual off, idle, ownership and cooldown', () => {
    const s = states[heat.id]
    expect(ready(heat, { ...s, attributes: { ...s.attributes, current_temperature: 16.5 } })).toBe(false)
    expect(ready(heat, { ...s, attributes: { ...s.attributes, hvac_action: 'idle' } })).toBe(false)
    expect(ready(flex, entity(flex.id, 'off'))).toBe(false)
    const id = deadline(heat.id)
    for (const [value, age, result] of [['1',900000,false],['0',599999,false],['0',600000,true]] as const) {
      expect(eligible(heat, { ...states, [id]: entity(id,value,'',age) }, now)).toBe(result)
    }
  })
  it('never emits a package for unapproved, duplicate or malformed targets', () => {
    for (const loads of [[], [heat,heat], [{ ...flex, approved:false }], [{ ...heat, id:'light.demo_bad' }],
      [{ ...heat, id:"climate.demo_{{bad}}" }], [{ ...heat, minutes:61 }], [{ ...heat, floor:0 }], [{ ...heat, watts:NaN }]]) {
      expect(() => loadPackage({ ...plan, loads })).toThrow()
    }
    expect(validPlan({ ...plan, energy: plan.power })).toBe(false)
    expect(validPlan({ ...plan, limit: Infinity })).toBe(false)
  })
  it('models a single cut at a time, restores multiple simultaneous timeouts and ignores partial hours', () => {
    const rows = [4,5.2,9].map((kwh,i) => ({startMs:i*3600000,endMs:(i+1)*3600000,kwh}))
    expect(replay(plan, [...rows, { ...rows[0],endMs:123 }])).toMatchObject({count:3,above:2,within:1})
    expect(replay(plan, [rows[0]]).simulated).toBe(4)
    expect(replay(plan, [rows[2]]).simulated).toBeGreaterThan(7)
    const dualTimeoutPlan: Plan = {
      ...plan,
      loads: [
        { ...heat, minutes: 10 },
        { ...flex, minutes: 9 },
      ],
    }
    expect(replay(dualTimeoutPlan, [{ startMs: 0, endMs: 3600000, kwh: 7 }]).simulated).toBeLessThan(7)
  })
  it('emits opt-in HA control with rollover-safe timing, deadlock-free recovery and zero conflict with legacy Peak Guard', () => {
    const yaml = loadPackage({ ...plan, loads: [heat, flex, { ...heat, id: heat.id + '_target' }] })
    expect(yaml).toContain('/config/packages/yggdrasil_load_control.yaml')
    const pkg = parse(yaml)
    expect(pkg.input_boolean.yggdrasil_load_control.initial).toBe(false)
    expect(Object.keys(pkg.input_number)).toHaveLength(5)
    const a = pkg.automation[0]
    expect(a.mode).toBe('single')
    expect(a.triggers[0]).toMatchObject({ trigger: 'time_pattern', minutes: '/1', seconds: 10 })
    expect(a.actions[0].variables.valid_meter).toContain("has_value('sensor.demo_power')")
    expect(a.actions[0].variables.valid_meter).toContain('last_reported or')
    expect(a.actions[0].variables.valid_meter).toContain('<= 3600')
    expect(a.actions[0].variables.priority_restore).toContain('not valid_meter')
    const actions = a.actions[1]
    // Urgent thermostat branch checks valid saved target in choose condition so default releases timer on corrupt helper
    expect(actions.then[0].then[0].choose[0].conditions).toContain('abs < 0.05')
    expect(actions.then[0].then[0].choose[0].conditions).toContain('ygg_saved_')
    expect(actions.then[0].then[0].choose[0].sequence).toHaveLength(1)
    expect(actions.then[0].then[0].default[0].data.value).toBe(0)
    expect(actions.then[1].then[0].choose[0].sequence[0].action).toBe('switch.turn_on')
    const branches = actions.else[0].choose
    expect(branches[0].conditions).toContain(heat.id + '_target')
    expect(branches[3].sequence[0].target.entity_id).toContain('ygg_saved_')
    expect(branches[3].sequence[1].target.entity_id).toBe(deadline(heat.id))
    expect(branches[3].sequence[2].data.temperature).toBe(16)
    expect(branches[4].sequence[1].action).toBe('switch.turn_off')

    // Verify zero helper or automation ID collisions with legacy Peak Guard package
    const legacy = parse(generatePeakGuardHaPackage({
      powerEntityId: plan.power,
      climateEntityId: heat.id,
      includeEnergyHelpers: false,
      hourlyEnergyEntityId: plan.energy,
      cutForecastKwh: 4.6,
      cutForecastMinutes: 2,
      cutHourlyKwh: 4.4,
      cutTargetTempC: 10,
      resetForecastKwh: 3.3,
      resetForecastMinutes: 5,
    }).yaml)
    const loadBooleans = new Set(Object.keys(pkg.input_boolean))
    const loadNumbers = new Set(Object.keys(pkg.input_number))
    const loadAutos = new Set(pkg.automation.map((x: { id: string }) => x.id))
    for (const k of Object.keys(legacy.input_boolean)) expect(loadBooleans.has(k)).toBe(false)
    for (const k of Object.keys(legacy.input_number)) expect(loadNumbers.has(k)).toBe(false)
    for (const x of legacy.automation) expect(loadAutos.has(x.id)).toBe(false)
  })
})
