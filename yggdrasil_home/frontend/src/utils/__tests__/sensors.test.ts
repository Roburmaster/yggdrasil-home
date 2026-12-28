import { describe, expect, it } from 'vitest'
import type { HAEntityState } from '../../types/ha'
import {
  cardEntityIds, isNumericSensor, resample, sensorColors, sensorLabels, siblingSensors, statisticsPoints, suggestedTitle, valueAt, valueAxis, withLive,
} from '../sensors'

const sensor = (id: string, name: string, deviceClass: string, unit: string, state = '1'): HAEntityState => ({
  entity_id: id, state, last_changed: '', last_updated: '',
  attributes: { friendly_name: name, device_class: deviceClass, unit_of_measurement: unit },
})
const temperature = sensor('sensor.demo_weather_temperature', 'Demo weather Temperature', 'temperature', '°C')
const humidity = sensor('sensor.demo_weather_humidity', 'Demo weather Humidity', 'humidity', '%')
const pressure = sensor('sensor.demo_weather_pressure', 'Demo weather Pressure', 'pressure', 'hPa')
const states = Object.fromEntries([pressure, humidity, temperature].map(entity => [entity.entity_id, entity]))
const ids = [temperature, humidity, pressure].map(entity => entity.entity_id)

describe('combined sensor cards', () => {
  it('recognizes numeric sensors, also while unavailable', () => {
    expect(isNumericSensor({ ...temperature, state: 'unavailable' })).toBe(true)
    expect(isNumericSensor(sensor('sensor.demo_text', 'Text', '', '', 'cloudy'))).toBe(false)
    expect(isNumericSensor(sensor('sensor.demo_date', 'Date', 'timestamp', '', '2026-01-01'))).toBe(false)
    expect(isNumericSensor(sensor('light.demo', 'Light', '', '', '5'))).toBe(false)
  })

  it('reads old cards and removes duplicates', () => {
    expect(cardEntityIds({ id: 'a', type: 'entity', width: 'half', entityId: ids[0] })).toEqual([ids[0]])
    expect(cardEntityIds({ id: 'a', type: 'entity', width: 'half', entityId: ids[0], extraEntityIds: [ids[1], ids[0]] })).toEqual(ids.slice(0, 2))
  })

  it('suggests measurements from the same device, or with the same name stem', () => {
    expect(siblingSensors(ids[0], states, null)).toEqual(ids.slice(1))
    const structure = {
      floors: [], areas: [], devices: [{ id: 'd1', name: 'Factory name', name_by_user: 'Weather' }, { id: 'd2' }],
      entities: [
        { entity_id: ids[0], device_id: 'd1' }, { entity_id: ids[2], device_id: 'd1' }, { entity_id: ids[1], device_id: 'd2' },
      ],
    }
    expect(siblingSensors(ids[0], states, structure)).toEqual([ids[2]])
    expect(suggestedTitle([ids[0], ids[2]], states, structure)).toBe('Weather')
    expect(suggestedTitle(ids, states, structure)).toBe('Demo weather')
    expect(suggestedTitle([ids[0]], states, structure)).toBe('Demo weather Temperature')
  })

  it('names measurements by type, or by the differing part of the name', () => {
    const names = { temperature: 'Temperatur' }
    expect(sensorLabels([temperature, humidity], names)).toEqual(['Temperatur', 'Humidity'])
    expect(sensorLabels([
      sensor('sensor.a', 'Demo Kitchen', 'temperature', '°C'), sensor('sensor.b', 'Demo Hall', 'temperature', '°C'),
    ], names)).toEqual(['Kitchen', 'Hall'])
  })

  it('never repeats a color on a card', () => {
    expect(new Set(sensorColors([temperature, temperature, undefined, humidity, pressure, pressure])).size).toBe(6)
  })
})

describe('graph data', () => {
  it('holds each reading until the next one', () => {
    expect(resample([{ ts: -50, value: 10 }, { ts: 25, value: 20 }], 0, 40, 4)).toEqual([10, 10, 15, 20])
  })

  it('leaves gaps before the first reading and during outages', () => {
    expect(resample([{ ts: 10, value: 1 }, { ts: 20, value: NaN }, { ts: 30, value: 2 }], 0, 40, 4)).toEqual([null, 1, null, 2])
    expect(resample([], 0, 40, 2)).toEqual([null, null])
  })

  it('has no holes in a steady reading when buckets do not divide evenly', () => {
    const from = 1_700_000_012_345
    const points = Array.from({ length: 96 }, (_, i) => ({ ts: from + i * 900_000, value: 91 }))
    for (const count of [60, 203, 217, 240]) {
      const values = resample(points, from, from + 86_400_000, count)
      expect(values).toHaveLength(count)
      expect(values.every(value => value !== null && Math.abs(value - 91) < 1e-6)).toBe(true)
    }
  })

  it('finds the reading at a time', () => {
    const points = [{ ts: 10, value: 1 }, { ts: 20, value: NaN }]
    expect([5, 15, 25].map(ts => valueAt(points, ts))).toEqual([null, 1, null])
  })

  it('keeps the live reading last', () => {
    const live = { ...temperature, state: '5', last_updated: new Date(1000).toISOString() }
    expect(withLive([{ ts: 2000, value: 4 }], live, 3000).at(-1)).toEqual({ ts: 2000, value: 5 })
    expect(withLive([], { ...live, state: 'unavailable' }, 3000)[0].value).toBeNaN()
  })

  it('makes a readable axis around the values', () => {
    const flat = valueAxis([21.5, 21.5], '°C')
    expect(flat.max - flat.min).toBeGreaterThanOrEqual(2)
    expect(valueAxis([120, 900], 'W').min).toBe(0)
    for (const values of [[], [0], [-3, 4], [1009.2, 1009.4], [0.001, 0.002]]) {
      const axis = valueAxis(values, 'x')
      expect(axis.max).toBeGreaterThan(axis.min)
      expect(axis.ticks.length).toBeLessThan(8)
      for (const value of values) expect(value >= axis.min && value <= axis.max).toBe(true)
    }
  })

  it('marks missing recorder periods as outages', () => {
    const at = 1_700_000_000_000
    const points = statisticsPoints([
      { start: at, end: at + 300_000, mean: 1 }, { start: at + 600_000, end: at + 900_000, mean: 2 },
      { start: at + 900_000, end: at + 1_200_000, mean: null, state: 3 },
    ])
    expect(points.map(point => point.ts - at)).toEqual([0, 300_000, 600_000, 900_000])
    expect(points.map(point => point.value)).toEqual([1, NaN, 2, 3])
  })
})
