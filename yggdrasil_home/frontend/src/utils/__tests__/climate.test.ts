import { expect, it } from 'vitest'
import { climateInfo, stepTemperature } from '../climate'

const heater = (state: string, attributes: Record<string, unknown>) =>
  climateInfo({ entity_id: 'climate.demo', state, attributes, last_changed: '', last_updated: '' })

it('keeps the measured and the set temperature apart', () => {
  const info = heater('heat', { current_temperature: 22.4, temperature: 10, hvac_action: 'idle', min_temp: 5, max_temp: 30 })
  expect(info).toMatchObject({ measured: 22.4, target: 10, action: 'idle', isOn: true, min: 5, max: 30, step: 0.5 })
})

it('turns on with a mode the thermostat has', () => {
  expect(heater('off', {}).onMode).toBe('heat')
  expect(heater('off', { hvac_modes: ['off', 'auto', 'heat'] }).onMode).toBe('heat')
  expect(heater('off', { hvac_modes: ['off', 'cool'] }).onMode).toBe('cool')
  expect(heater('unavailable', {})).toMatchObject({ available: false, isOn: false })
})

it('steps within the limits of the thermostat', () => {
  const limits = { min: 5, max: 30, step: 0.5 }
  expect(stepTemperature(21.3, 1, limits)).toBe(22)
  expect(stepTemperature(30, 1, limits)).toBe(30)
  expect(stepTemperature(5, -1, limits)).toBe(5)
  expect(stepTemperature(20.1, 1, { ...limits, step: 0.1 })).toBe(20.2)
})
