// What Home Assistant users who are not administrators may see and do. Administrators
// choose this in HA Setup; it is stored as `userAccess` in the shared project.
// Without a stored choice, users get the full limited-access set. Paired tablets have
// their own choices (`tabletAccess`), one shared and optionally one per named device.
// Locks and alarm panels can never be enabled here.

export const USER_MODULES = ['floorplan', 'consumers', 'load', 'vanaheim', 'heimdall', 'activity']

const CONTROL_DOMAINS = {
  light: ['light'],
  switch: ['switch', 'input_boolean'],
  climate: ['climate'],
  fan: ['fan', 'humidifier'],
  cover: ['cover'],
  media: ['media_player'],
}
export const USER_CONTROLS = Object.keys(CONTROL_DOMAINS)

const subset = (value, allowed) => Array.isArray(value) && new Set(value).size === value.length &&
  value.every(item => allowed.includes(item))

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function validChoices(value) {
  return subset(value.hiddenModules, USER_MODULES) &&
    subset(value.controls, USER_CONTROLS) &&
    Array.isArray(value.hiddenViews) && value.hiddenViews.length <= 200 &&
    value.hiddenViews.every(id => typeof id === 'string' && id.length <= 128)
}

export function validUserAccess(value) {
  return record(value) && Object.keys(value).length === 3 && validChoices(value)
}

// A wall tablet is for everyday use. Load control, Blueprints, System Health and the
// activity log are off until an administrator turns them on.
export const DEFAULT_TABLET_PROFILE = {
  hiddenModules: ['load', 'vanaheim', 'heimdall', 'activity'],
  hiddenViews: [],
  controls: USER_CONTROLS,
  startView: '', // the view to return to, or '' to stay
  idleMinutes: 5, // without touch, before the start view and the clock; 0 is never
  clock: false,
  nightFrom: '', // HH:MM, dims the page in between; both empty is off
  nightTo: '',
}

const CLOCK_TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

function validTabletProfile(value) {
  return record(value) && Object.keys(value).length === Object.keys(DEFAULT_TABLET_PROFILE).length &&
    validChoices(value) &&
    typeof value.startView === 'string' && value.startView.length <= 128 &&
    Number.isInteger(value.idleMinutes) && value.idleMinutes >= 0 && value.idleMinutes <= 120 &&
    typeof value.clock === 'boolean' &&
    ((value.nightFrom === '' && value.nightTo === '') ||
      [value.nightFrom, value.nightTo].every(time => typeof time === 'string' && CLOCK_TIME.test(time)))
}

export function validTabletAccess(value) {
  return record(value) && Object.keys(value).length === 2 && validTabletProfile(value.shared) &&
    record(value.devices) && Object.keys(value.devices).length <= 100 &&
    Object.entries(value.devices).every(([id, profile]) => id.length <= 64 && validTabletProfile(profile))
}

export function tabletProfile(state, deviceId) {
  const access = state.tabletAccess
  if (!access) return DEFAULT_TABLET_PROFILE
  return deviceId && Object.hasOwn(access.devices, deviceId) ? access.devices[deviceId] : access.shared
}

export function userAccess(state) {
  return state.userAccess ?? { hiddenModules: [], hiddenViews: [], controls: USER_CONTROLS }
}

export function controlDomains(access) {
  return new Set(access.controls.flatMap(control => CONTROL_DOMAINS[control]))
}

export function canSee(access, ...modules) {
  return modules.some(module => !access.hiddenModules.includes(module))
}

// The project without the parts that this client may not see. Views that are locked with a
// PIN keep their name, but not their cards.
export function visibleProject(state, access, locked = () => false) {
  const visible = { ...state }
  delete visible.userAccess
  delete visible.tabletAccess
  if (!canSee(access, 'floorplan')) delete visible.floorplan
  if (state.layout) {
    const views = state.layout.views.filter(view => !access.hiddenViews.includes(view.id))
      .map(view => locked(view.id) ? { ...view, cards: [], locked: true } : view)
    visible.layout = {
      ...state.layout,
      views: views.length ? views : [{ id: 'overview', name: 'Oversikt', isDefaultOverview: true, cards: [] }],
    }
  }
  return visible
}
