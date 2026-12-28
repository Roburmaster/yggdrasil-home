// Command policy for the /api/ha-ws bridge.
//
// The bridge authenticates upstream with an admin-level token (SUPERVISOR_TOKEN or
// HA_TOKEN). Home Assistant admins on Ingress keep full access. Paired tablets and
// non-admin Ingress users only get a read-mostly allowlist plus simple device control on entities
// that the admin placed in the shared project (bindings, layout, floorplan). For
// non-admin users the admin can narrow this further (userAccess.mjs).

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/

const LIMITED_READ_COMMANDS = new Set([
  'ping',
  'supported_features',
  'get_states',
  'subscribe_entities',
  'unsubscribe_events',
  'config/area_registry/list',
  'config/device_registry/list',
  'config/entity_registry/list',
  'config/floor_registry/list',
  'history/history_during_period',
  'recorder/statistics_during_period',
  'logbook/get_events',
  'trace/list',
  'trace/get',
])

const SWITCHING = ['turn_on', 'turn_off', 'toggle']
// Locks and alarm panels are deliberately absent: limited clients must never unlock or disarm.
export const LIMITED_SERVICES = {
  cover: new Set(['open_cover', 'close_cover', 'stop_cover', 'toggle', 'set_cover_position',
    'open_cover_tilt', 'close_cover_tilt', 'stop_cover_tilt', 'set_cover_tilt_position']),
  light: new Set(SWITCHING),
  switch: new Set(SWITCHING),
  fan: new Set([...SWITCHING, 'set_percentage', 'oscillate', 'set_direction', 'set_preset_mode']),
  input_boolean: new Set(SWITCHING),
  humidifier: new Set(SWITCHING),
  climate: new Set(['turn_on', 'turn_off', 'set_temperature', 'set_hvac_mode']),
  // Playback only: play_media could make a speaker fetch any address.
  media_player: new Set(['turn_on', 'turn_off', 'media_play', 'media_pause', 'media_next_track', 'media_previous_track',
    'media_seek', 'volume_set', 'volume_mute', 'select_source']),
}
const GENERIC_SERVICES = new Set(SWITCHING)
const TARGET_KEYS = new Set(['entity_id'])
const CALL_KEYS = new Set(['id', 'type', 'domain', 'service', 'service_data', 'target'])
const DATA_KEYS = {
  set_temperature: new Set(['temperature', 'target_temp_high', 'target_temp_low', 'hvac_mode']),
  set_hvac_mode: new Set(['hvac_mode']),
  set_cover_position: new Set(['position']),
  set_cover_tilt_position: new Set(['tilt_position']),
}

// light.turn_on on a light may also set brightness, white tone, color or effect.
const within = (value, min, max) => typeof value === 'number' && value >= min && value <= max
const LIGHT_DATA = {
  brightness_pct: value => within(value, 1, 100),
  color_temp_kelvin: value => within(value, 1000, 12000),
  hs_color: value => Array.isArray(value) && value.length === 2 && within(value[0], 0, 360) && within(value[1], 0, 100),
  effect: value => typeof value === 'string' && value.length <= 128,
}

const name = value => typeof value === 'string' && value.length <= 128
// Services whose data is checked value by value.
const CHECKED_DATA = {
  'light.turn_on': LIGHT_DATA,
  'fan.set_percentage': { percentage: value => within(value, 0, 100) },
  'fan.oscillate': { oscillating: value => typeof value === 'boolean' },
  'fan.set_direction': { direction: value => value === 'forward' || value === 'reverse' },
  'fan.set_preset_mode': { preset_mode: name },
  'media_player.media_seek': { seek_position: value => within(value, 0, 1e6) },
  'media_player.volume_set': { volume_level: value => within(value, 0, 1) },
  'media_player.volume_mute': { is_volume_muted: value => typeof value === 'boolean' },
  'media_player.select_source': { source: name },
}
const FORECAST_KEYS = new Set(['id', 'type', 'entity_id', 'forecast_type'])

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// Every entity id string found anywhere in the stored project. Limited clients cannot write
// these fields, so the set is controlled by the Ingress admin.
export function projectEntities(state) {
  const found = new Set()
  const walk = (value, depth) => {
    if (depth > 64) return
    if (typeof value === 'string') {
      if (ENTITY_ID.test(value)) found.add(value)
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1)
    } else if (record(value)) {
      for (const item of Object.values(value)) walk(item, depth + 1)
    }
  }
  for (const key of ['bindings', 'layout', 'floorplan']) walk(state?.[key], 0)
  return found
}

function targetEntities(msg) {
  if (!record(msg.target)) return null
  if (Object.keys(msg.target).some(key => !TARGET_KEYS.has(key))) return null
  const ids = Array.isArray(msg.target.entity_id) ? msg.target.entity_id : [msg.target.entity_id]
  if (!ids.length || ids.length > 20 || !ids.every(id => typeof id === 'string' && ENTITY_ID.test(id))) return null
  return ids
}

function allowedCall(msg, { entities, domains }) {
  if (Object.keys(msg).some(key => !CALL_KEYS.has(key))) return false
  if (typeof msg.domain !== 'string' || typeof msg.service !== 'string') return false
  const data = msg.service_data ?? {}
  if (!record(data)) return false
  const call = `${msg.domain}.${msg.service}`
  const checks = Object.hasOwn(CHECKED_DATA, call) ? CHECKED_DATA[call] : null
  if (checks) {
    if (!Object.entries(data).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value))) return false
  } else {
    const allowedData = Object.hasOwn(DATA_KEYS, msg.service) ? DATA_KEYS[msg.service] : new Set()
    if (Object.keys(data).some(key => !allowedData.has(key))) return false
    if (!Object.values(data).every(value => typeof value === 'number' || typeof value === 'string')) return false
  }
  const ids = targetEntities(msg)
  if (!ids) return false
  return ids.every(id => {
    if (!entities.has(id)) return false
    const entityDomain = id.split('.')[0]
    if (domains && !domains.has(entityDomain)) return false
    const services = Object.hasOwn(LIMITED_SERVICES, entityDomain) ? LIMITED_SERVICES[entityDomain] : null
    if (!services) return false
    if (msg.domain === 'homeassistant') return GENERIC_SERVICES.has(msg.service) && services.has(msg.service)
    return msg.domain === entityDomain && services.has(msg.service)
  })
}

// Returns { forward: string } with a canonical re-serialized message, or
// { reject: object|null } with an HA-shaped error to send back (null = drop silently).
export async function checkLimitedMessage(text, isBinary, loadPolicy) {
  if (isBinary) return { reject: null }
  let msg
  try {
    msg = JSON.parse(text)
  } catch {
    return { reject: null }
  }
  // HA accepts batched arrays; limited clients never need them, so fail closed.
  if (!record(msg) || typeof msg.type !== 'string') return { reject: null }
  if (msg.type === 'auth') return { reject: null }
  const deny = () => ({
    reject: {
      ...(Number.isSafeInteger(msg.id) ? { id: msg.id } : {}),
      type: 'result',
      success: false,
      error: { code: 'unauthorized', message: 'Not allowed with limited access' },
    },
  })
  if (!Number.isSafeInteger(msg.id)) return deny()
  let allowed = LIMITED_READ_COMMANDS.has(msg.type)
  if (msg.type === 'subscribe_events') {
    allowed = msg.event_type === 'state_changed'
  } else if (msg.type === 'weather/subscribe_forecast') {
    allowed = Object.keys(msg).every(key => FORECAST_KEYS.has(key)) &&
      ['hourly', 'daily'].includes(msg.forecast_type) && typeof msg.entity_id === 'string' &&
      msg.entity_id.startsWith('weather.') && (await loadPolicy()).entities.has(msg.entity_id)
  } else if (msg.type === 'call_service') {
    allowed = allowedCall(msg, await loadPolicy())
  } else if (msg.type === 'logbook/get_events') {
    allowed = (await loadPolicy()).logbook !== false
  } else if (allowed && msg.type.startsWith('trace/')) {
    allowed = (await loadPolicy()).traces !== false
  }
  if (!allowed) return deny()
  return { forward: JSON.stringify(msg) }
}
