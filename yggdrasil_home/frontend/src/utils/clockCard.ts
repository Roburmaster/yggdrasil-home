import type { HAEntityState } from '../types/ha'
import type { ForecastPoint } from './showcase'

type States = Record<string, HAEntityState>
const HOUR = 3600000

export const weatherEntities = (states: States) => Object.values(states).filter(entity => entity.entity_id.startsWith('weather.'))

export const batterySensors = (states: States) => Object.values(states).filter(entity =>
  entity.entity_id.startsWith('sensor.') && entity.attributes.device_class === 'battery' && entity.attributes.unit_of_measurement === '%')

/** The chosen weather, or the first one in the home. */
export const weatherFor = (states: States, chosen?: string) => chosen || (weatherEntities(states)[0]?.entity_id ?? '')

/** Five times from now: every third hour, or the next days when the weather source has no hours. */
export function nextWeather(hourly: ForecastPoint[], daily: ForecastPoint[], now: number): { points: ForecastPoint[]; days: boolean } {
  const known = (point: ForecastPoint) => point.temperature !== null
  const hours = hourly.filter(point => known(point) && point.time > now).filter((_, i) => i % 3 === 0).slice(0, 5)
  return hours.length > 1 ? { points: hours, days: false } : { points: daily.filter(point => known(point) && point.time > now - 12 * HOUR).slice(0, 5), days: true }
}

/** Degrees of the hands, from the top. */
export function clockHands(now: Date) {
  const minute = now.getMinutes() + now.getSeconds() / 60
  return { hour: ((now.getHours() % 12) + minute / 60) * 30, minute: minute * 6, second: now.getSeconds() * 6 }
}
