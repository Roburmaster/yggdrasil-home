import type { HAEntityState } from '../types/ha'
import type { ShowcaseStyle } from '../types/layout'
import type { HAStructureSnapshot } from './haFloorplanImport'
import { isNumericSensor } from './sensors'

type States = Record<string, HAEntityState>

export const SHOWCASE_STYLES: readonly ShowcaseStyle[] = ['aura', 'dial', 'window', 'turbine', 'sky', 'stage', 'orbit', 'room']
export const MAX_ROOM_ENTITIES = 16

const STYLE_BY_DOMAIN: Record<string, ShowcaseStyle> = {
  light: 'aura', climate: 'dial', cover: 'window', fan: 'turbine', weather: 'sky', media_player: 'stage',
}

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const texts = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])
const domainOf = (entityId: string) => entityId.split('.')[0]
const features = (entity?: HAEntityState) => number(entity?.attributes.supported_features) ?? 0
const known = (entity?: HAEntityState) => entity !== undefined && entity.state !== 'unavailable' && entity.state !== 'unknown'

export const isShowcase = (style: string | undefined): style is ShowcaseStyle =>
  SHOWCASE_STYLES.includes(style as ShowcaseStyle)

/** The showcase card made for this kind of entity, or null. */
export function showcaseStyleFor(entityId: string, entity?: HAEntityState): ShowcaseStyle | null {
  const domain = domainOf(entityId)
  if (Object.hasOwn(STYLE_BY_DOMAIN, domain)) return STYLE_BY_DOMAIN[domain]
  return isNumericSensor(entity) ? 'orbit' : null
}

// ── Ring geometry: 270° from lower left, clockwise, open at the bottom ──────────────────

const SWEEP_START = 135
const SWEEP = 270

export function polar(center: number, radius: number, ratio: number): [number, number] {
  const angle = ((SWEEP_START + ratio * SWEEP) * Math.PI) / 180
  return [center + radius * Math.cos(angle), center + radius * Math.sin(angle)]
}

/** Position 0–1 on the ring for a point relative to its center. The opening snaps to the nearest end. */
export function angleRatio(x: number, y: number): number {
  const along = ((Math.atan2(y, x) * 180) / Math.PI - SWEEP_START + 720) % 360
  if (along <= SWEEP) return along / SWEEP
  return along < SWEEP + (360 - SWEEP) / 2 ? 1 : 0
}

// ── Color wheel: hue clockwise from the top, saturation from the center ─────────────────

export function wheelColor(x: number, y: number, radius: number): [number, number] {
  const hue = Math.round(((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360) % 360
  return [hue, Math.round(Math.min(1, Math.hypot(x, y) / radius) * 100)]
}

/** Handle position in percent of the wheel's size. */
export function wheelPoint([hue, saturation]: [number, number]): [number, number] {
  const angle = (hue * Math.PI) / 180
  return [50 + (saturation / 2) * Math.sin(angle), 50 - (saturation / 2) * Math.cos(angle)]
}

// ── Covers ──────────────────────────────────────────────────────────────────────────────

const COVER = { open: 1, close: 2, position: 4, stop: 8, tilt: 128 }
const DOORS = new Set(['garage', 'gate', 'door'])

export function coverInfo(entity?: HAEntityState) {
  const flags = features(entity)
  const kind = String(entity?.attributes.device_class ?? '')
  const available = known(entity)
  const reported = number(entity?.attributes.current_position)
  return {
    available,
    look: DOORS.has(kind) ? 'door' as const : kind === 'curtain' ? 'curtain' as const : 'blind' as const,
    /** 0 closed – 100 open. Covers without a position are open or closed. */
    position: !available ? null : reported ?? (entity!.state === 'closed' ? 0 : 100),
    hasPosition: reported !== null,
    tilt: number(entity?.attributes.current_tilt_position),
    moving: entity?.state === 'opening' ? 1 : entity?.state === 'closing' ? -1 : 0,
    canOpen: (flags & COVER.open) !== 0,
    canClose: (flags & COVER.close) !== 0,
    canStop: (flags & COVER.stop) !== 0,
    canPosition: (flags & COVER.position) !== 0,
    canTilt: (flags & COVER.tilt) !== 0,
  }
}

// ── Fans ────────────────────────────────────────────────────────────────────────────────

const FAN = { speed: 1, oscillate: 2, direction: 4, preset: 8 }

export function fanInfo(entity?: HAEntityState) {
  const flags = features(entity)
  const a = entity?.attributes ?? {}
  const isOn = entity?.state === 'on'
  const step = number(a.percentage_step)
  return {
    available: known(entity),
    isOn,
    canSpeed: (flags & FAN.speed) !== 0,
    percentage: isOn ? number(a.percentage) : 0,
    step: step !== null && step > 0 ? step : 1,
    canOscillate: (flags & FAN.oscillate) !== 0,
    oscillating: a.oscillating === true,
    canReverse: (flags & FAN.direction) !== 0,
    reverse: a.direction === 'reverse',
    presets: flags & FAN.preset ? texts(a.preset_modes) : [],
    preset: typeof a.preset_mode === 'string' ? a.preset_mode : null,
  }
}

// ── Media players ───────────────────────────────────────────────────────────────────────

const MEDIA = { pause: 1, seek: 2, volume: 4, mute: 8, previous: 16, next: 32, on: 128, off: 256, source: 2048, play: 16384 }
const ASLEEP = new Set(['off', 'standby', 'unavailable', 'unknown'])

export function mediaInfo(entity: HAEntityState | undefined, nowMs: number) {
  const flags = features(entity)
  const a = entity?.attributes ?? {}
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null)
  const playing = entity?.state === 'playing'
  const duration = number(a.media_duration)
  let position = number(a.media_position)
  const measured = Date.parse(String(a.media_position_updated_at ?? ''))
  if (position !== null && playing && Number.isFinite(measured)) position += Math.max(0, (nowMs - measured) / 1000)
  if (position !== null && duration) position = Math.min(duration, position)
  return {
    available: known(entity),
    isOn: entity !== undefined && !ASLEEP.has(entity.state),
    playing,
    title: text(a.media_title),
    artist: text(a.media_artist) ?? text(a.media_series_title) ?? text(a.app_name),
    album: text(a.media_album_name),
    picture: text(a.entity_picture),
    duration: duration || null,
    position,
    volume: number(a.volume_level) === null ? null : Math.round(number(a.volume_level)! * 100),
    muted: a.is_volume_muted === true,
    source: text(a.source),
    sources: flags & MEDIA.source ? texts(a.source_list) : [],
    canPlay: (flags & (MEDIA.play | MEDIA.pause)) !== 0,
    canSeek: (flags & MEDIA.seek) !== 0,
    canVolume: (flags & MEDIA.volume) !== 0,
    canMute: (flags & MEDIA.mute) !== 0,
    canPrevious: (flags & MEDIA.previous) !== 0,
    canNext: (flags & MEDIA.next) !== 0,
    canTurnOn: (flags & MEDIA.on) !== 0,
    canTurnOff: (flags & MEDIA.off) !== 0,
  }
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
  if (!parts[0]) parts.shift()
  return parts.map((part, i) => (i ? String(part).padStart(2, '0') : part)).join(':')
}

// ── Weather ─────────────────────────────────────────────────────────────────────────────

export interface SkyLook {
  cloud: number
  gloom: number
  fog: number
  lightning: boolean
  fall: 'rain' | 'snow' | 'hail' | null
  strength: number
}

const sky = (cloud: number, gloom = 0, fall: SkyLook['fall'] = null, strength = 0, extra: Partial<SkyLook> = {}): SkyLook =>
  ({ cloud, gloom, fog: 0, lightning: false, fall, strength, ...extra })

const SKIES: Record<string, SkyLook> = {
  sunny: sky(0.12), 'clear-night': sky(0.08), partlycloudy: sky(0.52), cloudy: sky(0.95, 0.12),
  fog: sky(0.8, 0.1, null, 0, { fog: 1 }), rainy: sky(0.97, 0.5, 'rain', 0.45), pouring: sky(1, 0.8, 'rain', 1),
  snowy: sky(0.95, 0.12, 'snow', 0.7), 'snowy-rainy': sky(0.97, 0.4, 'snow', 0.4), hail: sky(1, 0.65, 'hail', 0.8),
  lightning: sky(0.98, 0.85, null, 0, { lightning: true }),
  'lightning-rainy': sky(1, 0.9, 'rain', 0.85, { lightning: true }),
  windy: sky(0.35), 'windy-variant': sky(0.7), exceptional: sky(0.9, 0.5),
}

export const skyLook = (condition: string | undefined): SkyLook =>
  condition !== undefined && Object.hasOwn(SKIES, condition) ? SKIES[condition] : sky(0.4)

const hourOf = (ms: number) => new Date(ms).getHours() + new Date(ms).getMinutes() / 60

/**
 * Sun height in degrees and position across the sky 0–1. Exact now when sun.sun exists,
 * otherwise a fair picture based on sunrise and sunset.
 */
export function sunPosition(states: States, at: number, now: number): { elevation: number; across: number } {
  const sun = states['sun.sun']?.attributes
  const elevation = number(sun?.elevation)
  const azimuth = number(sun?.azimuth)
  if (elevation !== null && azimuth !== null && Math.abs(at - now) < 30 * 60000) {
    return { elevation, across: Math.min(1, Math.max(0, (azimuth - 60) / 240)) }
  }
  const time = (value: unknown, fallback: number) => {
    const ms = Date.parse(String(value ?? ''))
    return Number.isFinite(ms) ? hourOf(ms) : fallback
  }
  const rise = time(sun?.next_rising, 7)
  const set = time(sun?.next_setting, 19)
  const day = set > rise ? set - rise : 12
  const hour = hourOf(at)
  const share = (hour - rise) / day
  if (share >= 0 && share <= 1) {
    return { elevation: Math.sin(share * Math.PI) * Math.min(55, Math.max(6, (day - 4) * 4)), across: share }
  }
  const night = ((hour - rise - day + 24) % 24) / (24 - day)
  return { elevation: -Math.sin(night * Math.PI) * 35, across: night }
}

const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14)
const LUNATION = 29.530588853 * 86400000
/** 0 new, 0.5 full. */
export const moonPhase = (ms: number) => ((((ms - NEW_MOON) / LUNATION) % 1) + 1) % 1

export interface ForecastPoint {
  time: number
  condition: string
  temperature: number | null
  low: number | null
  rain: number | null
  chance: number | null
}
export type ForecastKind = 'hourly' | 'daily'

export function parseForecast(event: unknown): ForecastPoint[] {
  const rows = (event as { forecast?: unknown } | null)?.forecast
  if (!Array.isArray(rows)) return []
  return rows.flatMap(row => {
    const time = Date.parse(String(row?.datetime ?? ''))
    return Number.isFinite(time) ? [{
      time,
      condition: String(row.condition ?? ''),
      temperature: number(row.temperature),
      low: number(row.templow),
      rain: number(row.precipitation),
      chance: number(row.precipitation_probability),
    }] : []
  })
}

export const forecastKinds = (entity?: HAEntityState): ForecastKind[] => [
  ...(features(entity) & 2 ? ['hourly' as const] : []),
  ...(features(entity) & 1 ? ['daily' as const] : []),
]

// ── Rooms ───────────────────────────────────────────────────────────────────────────────

const ROOM_ORDER = ['light', 'switch', 'input_boolean', 'climate', 'cover', 'fan', 'humidifier', 'media_player']
const ROOM_SENSORS = ['temperature', 'humidity', 'carbon_dioxide', 'power', 'illuminance']

export function fitsRoom(entityId: string, entity?: HAEntityState): boolean {
  return ROOM_ORDER.includes(domainOf(entityId)) || isNumericSensor(entity)
}

/** What a Home Assistant area offers for a room card, most useful first. Diagnostics are left out. */
export function areaEntities(areaId: string, structure: HAStructureSnapshot, states: States): string[] {
  const devices = new Map(structure.devices.map(device => [device.id, device.area_id]))
  const rank = (id: string) => {
    const place = ROOM_ORDER.indexOf(domainOf(id))
    return place >= 0 ? place : ROOM_ORDER.length + ROOM_SENSORS.indexOf(String(states[id]?.attributes.device_class))
  }
  return structure.entities
    .filter(entry => !entry.disabled_by && states[entry.entity_id] &&
      (entry.area_id ?? devices.get(entry.device_id ?? '')) === areaId)
    .map(entry => entry.entity_id)
    .filter(id => ROOM_ORDER.includes(domainOf(id)) ||
      (domainOf(id) === 'sensor' && ROOM_SENSORS.includes(String(states[id].attributes.device_class))))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .slice(0, MAX_ROOM_ENTITIES)
}

/** Average of the lights that are on. */
export function averageBrightness(values: (number | null)[]): number | null {
  const lit = values.filter(value => value !== null)
  return lit.length ? Math.round(lit.reduce((sum, value) => sum + value, 0) / lit.length) : null
}

// ── Demo mode ───────────────────────────────────────────────────────────────────────────

/** The state after a service call in demo mode, or null when the service is not simulated here. */
export function demoShowcaseService(
  entity: HAEntityState, service: string, data: Record<string, unknown>, now = new Date()
): HAEntityState | null {
  const next = (state: string, attributes: Record<string, unknown> = {}): HAEntityState => ({
    ...entity, state, attributes: { ...entity.attributes, ...attributes }, last_updated: now.toISOString(),
  })
  const domain = domainOf(entity.entity_id)
  if (domain === 'cover') {
    const move = (position: number) => next(position ? 'open' : 'closed', { current_position: position })
    if (service === 'open_cover') return move(100)
    if (service === 'close_cover') return move(0)
    if (service === 'toggle') return move(entity.state === 'closed' ? 100 : 0)
    if (service === 'set_cover_position') return move(Number(data.position))
    if (service === 'set_cover_tilt_position') return next(entity.state, { current_tilt_position: data.tilt_position })
    return service === 'stop_cover' ? entity : null
  }
  if (domain === 'fan') {
    if (service === 'set_percentage') return next(data.percentage ? 'on' : 'off', { percentage: data.percentage, preset_mode: null })
    if (service === 'oscillate') return next(entity.state, { oscillating: data.oscillating })
    if (service === 'set_direction') return next(entity.state, { direction: data.direction })
    if (service === 'set_preset_mode') return next('on', { preset_mode: data.preset_mode })
    return null
  }
  if (domain === 'media_player') {
    const { position } = mediaInfo(entity, now.getTime())
    const at = (seconds: unknown) => ({ media_position: seconds, media_position_updated_at: now.toISOString() })
    if (service === 'media_play') return next('playing', at(position))
    if (service === 'media_pause') return next('paused', at(position))
    if (service === 'media_next_track' || service === 'media_previous_track') return next('playing', at(0))
    if (service === 'media_seek') return next(entity.state, at(data.seek_position))
    if (service === 'volume_set') return next(entity.state, { volume_level: data.volume_level, is_volume_muted: false })
    if (service === 'volume_mute') return next(entity.state, { is_volume_muted: data.is_volume_muted })
    if (service === 'select_source') return next(entity.state, { source: data.source })
    if (service === 'turn_on') return next('idle')
    return null
  }
  return null
}
