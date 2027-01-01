import { describe, expect, it } from 'vitest'
import { powerGoals } from '../../config/powerLimit'
import type { HAEntityState } from '../../types/ha'
import { cutStatus } from '../cutStatus'
import { deadline } from '../loadPlan'

const bindings = { peakGuardToggle: 'input_boolean.guard', primaryClimate: 'climate.living' }
const goals = powerGoals(5)
const states = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([entity_id, state]) => [entity_id, { entity_id, state, attributes: {} } as unknown as HAEntityState]))

describe('cutStatus', () => {
  it('names the devices held back by the peak guard and by load control', () => {
    const now = states({ 'input_boolean.guard': 'on', [deadline('switch.water_heater')]: '1798800000', [deadline('switch.car')]: '0' })
    expect(cutStatus(now, bindings, goals, 2, 1)).toEqual({ level: 'active', ids: ['climate.living', 'switch.water_heater'] })
  })

  it('shows load control without a peak guard or a limit', () => {
    expect(cutStatus(states({ [deadline('climate.bath_2')]: '5' }), { peakGuardToggle: '', primaryClimate: '' }, null, null, null))
      .toEqual({ level: 'active', ids: ['climate.bath_2'] })
  })

  it('warns before a cut, only when the peak guard is there', () => {
    const ready = states({ 'input_boolean.guard': 'off' })
    expect(cutStatus(ready, bindings, goals, 4.7, 1)?.level).toBe('due')
    expect(cutStatus(ready, bindings, goals, 4.3, 1)?.level).toBe('near')
    expect(cutStatus(ready, bindings, goals, 3, 4.5)?.level).toBe('due')
    expect(cutStatus(ready, bindings, goals, 3, 1)).toBeNull()
    expect(cutStatus(states({}), bindings, goals, 6, 5)).toBeNull()
    expect(cutStatus(states({ 'input_boolean.guard': 'unavailable' }), bindings, goals, 6, 5)).toBeNull()
  })
})
