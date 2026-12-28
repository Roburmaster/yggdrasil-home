import type { HAEntityState } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import type { TRANSLATIONS } from '../i18n/translations'
import { climateInfo } from './climate'
import { formatNumberNb, parseNumericState } from './format'
import { cardEntityIds } from './sensors'
import { coverInfo, fanInfo, mediaInfo } from './showcase'

type Texts = (typeof TRANSLATIONS)['nb'] | (typeof TRANSLATIONS)['en']

/** One line for a minimized showcase card, or null when the usual summary fits. */
export function showcaseSummary(
  card: DashboardCardConfig, states: Record<string, HAEntityState>, t: Texts, locale: string
): string | null {
  const entity = states[card.entityId ?? '']
  const degrees = (value: unknown) => `${formatNumberNb(typeof value === 'number' ? value : null, 1, locale)}°`
  if (card.entityStyle === 'room') {
    const ids = cardEntityIds(card)
    const lights = ids.filter(id => id.startsWith('light.'))
    const on = lights.filter(id => states[id]?.state === 'on').length
    const thermometer = ids.find(id => states[id]?.attributes.device_class === 'temperature')
    const heater = ids.find(id => id.startsWith('climate.'))
    const temperature = thermometer ? parseNumericState(states[thermometer]) : heater ? climateInfo(states[heater]).measured : null
    return [
      temperature !== null && degrees(temperature),
      lights.length > 0 && (on ? t.showcase.lightsOn(on, lights.length) : t.showcase.lightsOff),
    ].filter(Boolean).join(' · ') || t.showcase.devices(ids.length)
  }
  if (!entity || entity.state === 'unavailable') return null
  if (card.entityStyle === 'dial') {
    const climate = climateInfo(entity)
    return climate.isOn ? `${degrees(climate.measured)} → ${degrees(climate.target)}` : t.off
  }
  if (card.entityStyle === 'window') {
    const { position, hasPosition } = coverInfo(entity)
    return position === 0 ? t.showcase.closed : hasPosition && position !== 100 ? t.showcase.openPct(position!) : t.showcase.open
  }
  if (card.entityStyle === 'turbine') {
    const fan = fanInfo(entity)
    return !fan.isOn ? t.off : fan.percentage ? `${Math.round(fan.percentage)} %` : t.on
  }
  if (card.entityStyle === 'sky') {
    const names: Record<string, string> = t.showcase.weather
    return `${degrees(entity.attributes.temperature)} · ${names[entity.state] ?? entity.state}`
  }
  if (card.entityStyle === 'stage') {
    const media = mediaInfo(entity, 0)
    return media.playing ? media.title ?? t.showcase.playing : media.isOn ? t.showcase.paused : t.off
  }
  return null
}
