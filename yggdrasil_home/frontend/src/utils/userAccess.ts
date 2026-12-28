export const USER_MODULES = ['floorplan', 'consumers', 'load', 'vanaheim', 'heimdall', 'activity'] as const
export const USER_CONTROLS = ['light', 'switch', 'climate', 'fan', 'cover', 'media'] as const

export type UserModule = (typeof USER_MODULES)[number]
export type UserControl = (typeof USER_CONTROLS)[number]

/** What Home Assistant users who are not administrators may see and do. Enforced by the server. */
export interface UserAccess {
  hiddenModules: UserModule[]
  hiddenViews: string[]
  controls: UserControl[]
}

/** Sent by the server to such users only. */
export type UserLimits = Pick<UserAccess, 'hiddenModules' | 'controls'>

export const DEFAULT_USER_ACCESS: UserAccess = { hiddenModules: [], hiddenViews: [], controls: [...USER_CONTROLS] }

const CONTROL_BY_DOMAIN: Record<string, UserControl> = {
  light: 'light',
  switch: 'switch',
  input_boolean: 'switch',
  climate: 'climate',
  fan: 'fan',
  humidifier: 'fan',
  cover: 'cover',
  media_player: 'media',
}

export function mayControl(limits: UserLimits | undefined, entityId: string | undefined) {
  if (!limits || !entityId) return true
  const control = CONTROL_BY_DOMAIN[entityId.split('.')[0]]
  return control !== undefined && limits.controls.includes(control)
}

/** The tab to show: falls back to the first view when the saved tab is hidden or gone. */
export function visibleTab(limits: UserLimits | undefined, tab: string, viewIds: string[]) {
  if (!limits || viewIds.includes(tab)) return tab
  const module = USER_MODULES.find(id => id === tab)
  return module && !limits.hiddenModules.includes(module) ? tab : viewIds[0]
}
