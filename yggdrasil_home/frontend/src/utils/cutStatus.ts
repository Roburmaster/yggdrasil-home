import type { EntityBindings } from '../config/haEntities'
import type { PowerGoals } from '../config/powerLimit'
import type { States } from './loadPlan'

export interface CutStatus {
  /** active: automations hold devices back now. due: the forecast has passed the cut level. near: close to it. */
  level: 'active' | 'due' | 'near'
  /** The devices that are held back. */
  ids: string[]
}

const DEADLINE = /^input_number\.ygg_load_(climate|switch)_(.+)$/

/** What the peak guard and the load control automations are doing, or null when there is nothing to tell. */
export function cutStatus(
  states: States,
  bindings: Pick<EntityBindings, 'peakGuardToggle' | 'primaryClimate'>,
  goals: PowerGoals | null,
  forecastKwh: number | null,
  hourKwh: number | null,
): CutStatus | null {
  const ids: string[] = []
  const guard = states[bindings.peakGuardToggle]
  if (guard?.state === 'on' && bindings.primaryClimate) ids.push(bindings.primaryClimate)
  for (const id in states) {
    // Load control keeps a deadline above zero for every device it has paused.
    const device = DEADLINE.exec(id)
    if (device && Number(states[id].state) > 0) ids.push(`${device[1]}.${device[2]}`)
  }
  if (guard?.state === 'on' || ids.length > 0) return { level: 'active', ids: [...new Set(ids)] }
  // Without the peak guard in Home Assistant nothing will be cut, so there is nothing to warn about.
  if (guard?.state !== 'off' || !goals) return null
  const from = (forecast: number, hour: number) =>
    (forecastKwh !== null && forecastKwh >= forecast) || (hourKwh !== null && hourKwh >= hour)
  if (from(goals.cutForecastKwh, goals.cutHourlyKwh)) return { level: 'due', ids: [] }
  return from(goals.nearForecastKwh, goals.nearHourlyKwh) ? { level: 'near', ids: [] } : null
}
