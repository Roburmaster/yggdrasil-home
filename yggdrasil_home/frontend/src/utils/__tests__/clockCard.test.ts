import { describe, expect, it } from 'vitest'
import type { HAEntityState } from '../../types/ha'
import { batterySensors, clockHands, nextWeather, weatherFor } from '../clockCard'

const HOUR = 3600000
const now = Date.UTC(2027, 0, 1, 12)
const points = (step: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ time: now + (i + 1) * step, condition: 'sunny', temperature: i, low: null, rain: null, chance: null }))
const entity = (entity_id: string, attributes = {}) => ({ entity_id, state: '50', attributes }) as unknown as HAEntityState

describe('clock card', () => {
  it('shows every third hour, and days when there are no hours', () => {
    expect(nextWeather(points(HOUR, 24), points(24 * HOUR, 6), now)).toMatchObject({ days: false, points: [0, 3, 6, 9, 12].map(temperature => ({ temperature })) })
    expect(nextWeather([], points(24 * HOUR, 6), now)).toMatchObject({ days: true, points: { length: 5 } })
    expect(nextWeather([], [], now).points).toEqual([])
  })

  it('uses the chosen weather, or the first one', () => {
    const states = { 'sun.sun': entity('sun.sun'), 'weather.home': entity('weather.home') }
    expect(weatherFor(states)).toBe('weather.home')
    expect(weatherFor(states, 'weather.cabin')).toBe('weather.cabin')
    expect(weatherFor({})).toBe('')
  })

  it('offers only battery levels in percent', () => {
    const level = entity('sensor.phone', { device_class: 'battery', unit_of_measurement: '%' })
    expect(batterySensors({ a: level, b: entity('sensor.volt', { device_class: 'battery', unit_of_measurement: 'V' }), c: entity('binary_sensor.low', { device_class: 'battery' }) })).toEqual([level])
  })

  it('turns the hands', () => {
    const at = new Date(2027, 0, 1, 15, 30, 59)
    expect(clockHands(at).hour).toBeCloseTo(105.49, 1)
    expect(clockHands(at).minute).toBeCloseTo(185.9, 1)
    expect(clockHands(at).second).toBe(354)
  })
})
