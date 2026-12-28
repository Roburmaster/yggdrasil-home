// What Home Assistant users who are not administrators may see and do. Administrators
// choose this in HA Setup; it is stored as `userAccess` in the shared project.
// Without a stored choice, users get the full limited-access set. Paired tablets are
// not affected. Locks and alarm panels can never be enabled here.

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

export function validUserAccess(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 3 &&
    subset(value.hiddenModules, USER_MODULES) &&
    subset(value.controls, USER_CONTROLS) &&
    Array.isArray(value.hiddenViews) && value.hiddenViews.length <= 200 &&
    value.hiddenViews.every(id => typeof id === 'string' && id.length <= 128)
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

// The project without the parts that are hidden from users.
export function visibleProject(state) {
  const access = userAccess(state)
  const visible = { ...state }
  delete visible.userAccess
  if (!canSee(access, 'floorplan')) delete visible.floorplan
  if (state.layout) {
    const views = state.layout.views.filter(view => !access.hiddenViews.includes(view.id))
    visible.layout = {
      ...state.layout,
      views: views.length ? views : [{ id: 'overview', name: 'Oversikt', isDefaultOverview: true, cards: [] }],
    }
  }
  return visible
}
