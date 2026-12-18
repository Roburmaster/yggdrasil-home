import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { deadline, eligible, preview, reading, ready, replay, validPlan, type Plan } from '../loadPlan'
import { loadPackage } from '../loadPackage'

const now = new Date(2026, 0, 1, 10, 30)
const heat = { id: 'climate.demo_heat', watts: 1000, minutes: 15, floor: 16, approved: false }
const flex = { ...heat, id: 'switch.demo_load', approved: true }
const plan: Plan = { limit: 4.9, power: 'sensor.demo_power', energy: 'sensor.demo_hour', loads: [heat, flex] }
function entity(id: string, state: string, unit = '', age = 0) {
  const iso = new Date(now.getTime() - age).toISOString()
  return { entity_id: id, state, last_changed: iso, last_updated: iso,
    attributes: { unit_of_measurement: unit, current_temperature: 20, temperature: 22, hvac_action: 'heating' } }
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
  it('fails closed on missing, stale or invalid readings', () => {
    expect(preview(plan, {}, now)).toBeNull()
    for (const e of [entity(plan.power, 'unknown', 'W'), entity(plan.power, '42','V'), entity(plan.power, '5','kW',300001)]) {
      expect(reading(e, true, now.getTime())).toBeNull()
    }
    expect(reading(entity(plan.energy, '-1','Wh'), false, now.getTime())).toBeNull()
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
  it('models a single cut at a time and ignores partial hours', () => {
    const rows = [4,5.2,9].map((kwh,i) => ({startMs:i*3600000,endMs:(i+1)*3600000,kwh}))
    expect(replay(plan, [...rows, { ...rows[0],endMs:123 }])).toMatchObject({count:3,above:2,within:1})
    expect(replay(plan, [rows[0]]).simulated).toBe(4)
    expect(replay(plan, [rows[2]]).simulated).toBeGreaterThan(7)
  })
  it('emits opt-in HA control with unique persistent helpers and recovery ahead of new cuts', () => {
    const pkg = parse(loadPackage({ ...plan, loads:[heat,flex,{...heat,id:heat.id+'_target'}] }))
    expect(pkg.input_boolean.yggdrasil_load_control.initial).toBe(false)
    expect(Object.keys(pkg.input_number)).toHaveLength(5)
    const a = pkg.automation[0]
    expect(a.mode).toBe('single')
    expect(a.actions[0].variables.priority_restore).toContain('not valid_meter')
    const actions = a.actions[1]
    expect(actions.then[0].then[0].default[0].data.value).toBe(0)
    expect(actions.then[1].then[0].choose[0].sequence[0].action).toBe('switch.turn_on')
    const branches = actions.else[0].choose
    expect(branches[0].conditions).toContain(heat.id + '_target')
    expect(branches[3].sequence[0].target.entity_id).toContain('ygg_saved_')
    expect(branches[3].sequence[1].target.entity_id).toBe(deadline(heat.id))
    expect(branches[3].sequence[2].data.temperature).toBe(16)
    expect(branches[4].sequence[1].action).toBe('switch.turn_off')
  })
})
