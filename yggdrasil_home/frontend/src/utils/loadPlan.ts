import type { HAEntityState, HourlyStatEntry } from '../types/ha'
import type { EntityBindings } from '../config/haEntities'

export interface Load {
  id: string
  watts: number
  minutes: number
  floor: number
  approved: boolean
}
export interface Plan {
  limit: number
  power: string
  energy: string
  loads: Load[]
}
export type States = Record<string, HAEntityState>
export type DeviceIssue = 'missing' | 'state' | 'no_temp' | 'range' | 'min_temp' | 'max_temp' | null

export const master = 'input_boolean.yggdrasil_load_control'
export const climate = (id: string) => id.startsWith('climate.')
export const key = (id: string) => 'ygg_load_' + id.replace('.', '_')
export const deadline = (id: string) => 'input_number.' + key(id)
export const safeId = (id: string) => /^(climate|switch)\.[a-z0-9_]{1,120}$/.test(id)
export const reserve = 0.1
export const cooldown = 600
export const POWER_MAX_AGE_MS = 300000
export const ENERGY_MAX_AGE_MS = 3600000
export const CLOCK_SKEW_MS = 60000

export function validLoad(l: Load) {
  return safeId(l.id) && Number.isInteger(l.watts) && l.watts >= 10 && l.watts <= 25000 &&
    Number.isInteger(l.minutes) && l.minutes >= 5 && l.minutes <= 60 &&
    (climate(l.id) ? Number.isInteger(l.floor) && l.floor >= 12 && l.floor <= 25 : l.approved === true)
}

export function validPlan(p: Plan) {
  return Number.isFinite(p.limit) && p.limit >= 0.5 && p.limit <= 100 &&
    [p.power, p.energy].every(id => /^sensor\.[a-z0-9_]{1,120}$/.test(id)) && p.power !== p.energy &&
    p.loads.length > 0 && p.loads.length <= 12 && p.loads.every(validLoad) &&
    new Set(p.loads.map(l => l.id)).size === p.loads.length
}

export function reading(s: HAEntityState | undefined, power: boolean, now: number) {
  if (!s?.state.trim() || !Number.isFinite(Number(s.state))) return null
  const age = now - Date.parse(s.last_updated)
  const maxAge = power ? POWER_MAX_AGE_MS : ENERGY_MAX_AGE_MS
  if (!(age >= -CLOCK_SKEW_MS && age <= maxAge)) return null
  const unit = s.attributes.unit_of_measurement
  const value = Number(s.state)
  if (!power && value < 0) return null
  if (unit === (power ? 'W' : 'Wh')) return value / 1000
  return unit === (power ? 'kW' : 'kWh') ? value : null
}

export function deviceIssue(l: Load, s?: HAEntityState): DeviceIssue {
  if (!s || s.state === 'unavailable' || s.state === 'unknown') return 'missing'
  if (!climate(l.id)) return ['on', 'off'].includes(s.state) ? null : 'state'
  if (!['heat', 'off'].includes(s.state)) return 'state'
  const a = s.attributes ?? {}
  if (typeof a.temperature !== 'number' || typeof a.current_temperature !== 'number') return 'no_temp'
  if (a.temperature > 35) return 'range'
  if (Number(a.min_temp ?? 12) > l.floor) return 'min_temp'
  if (Number(a.max_temp ?? 35) < l.floor) return 'max_temp'
  return null
}

export function suggestMeasuredWatts(id: string, states: States, bindings?: EntityBindings): number | null {
  const toWatts = (sensor?: HAEntityState): number | null => {
    if (!sensor) return null
    const unit = sensor.attributes?.unit_of_measurement
    if (unit !== 'W' && unit !== 'kW') return null
    const raw = Number(sensor.state)
    if (!Number.isFinite(raw)) return null
    const watts = Math.round(raw * (unit === 'kW' ? 1000 : 1))
    return watts >= 100 && watts <= 25000 ? watts : null
  }
  if (bindings?.primaryClimate && id === bindings.primaryClimate && bindings.primaryClimatePower) {
    const bound = toWatts(states[bindings.primaryClimatePower])
    if (bound !== null) return bound
  }
  const slug = id.split('.')[1]
  if (!slug) return null
  for (const suffix of ['_power', '_effekt', '_watt', '_active_power', '_current_power']) {
    const candidate = toWatts(states['sensor.' + slug + suffix])
    if (candidate !== null) return candidate
  }
  return null
}

export function suspiciousEnergySensor(id: string, s: HAEntityState | undefined, limit: number): boolean {
  if (!id || !s) return false
  const hay = `${id} ${String(s.attributes?.friendly_name ?? '')}`.toLowerCase()
  if (/\b(total|daily|i_dag|today|lifetime|accumulated|prognose|forecast|month|year)\b|_total_|_daily_|_i_dag|_prognose|_forecast/.test(hay) &&
      !/(hour|time|denne_timen|this_hour)/.test(hay)) {
    return true
  }
  const unit = s.attributes?.unit_of_measurement
  const raw = Number(s.state)
  if (!Number.isFinite(raw)) return false
  const kwh = unit === 'Wh' ? raw / 1000 : unit === 'kWh' ? raw : null
  return kwh !== null && Number.isFinite(limit) && limit > 0 && kwh > Math.max(limit * 3, 25)
}

export function detectPeakGuardConflict(plan: Plan, states: States, bindings?: EntityBindings): boolean {
  if (states['automation.yggdrasil_peak_guard_cut']?.state === 'on') return true
  const toggleId = bindings?.peakGuardToggle
  if (toggleId && states[toggleId]?.state === 'on') return true
  if (bindings?.primaryClimate && plan.loads.some(l => l.id === bindings.primaryClimate)) {
    if (toggleId && states[toggleId]) return true
    if (states['automation.yggdrasil_peak_guard_cut']) return true
  }
  return false
}

export function ready(l: Load, s?: HAEntityState) {
  if (!s || !validLoad(l)) return false
  if (!climate(l.id)) return s.state === 'on'
  const a = s.attributes
  return s.state === 'heat' && typeof a.temperature === 'number' && a.temperature > l.floor && a.temperature <= 35 &&
    typeof a.current_temperature === 'number' && a.current_temperature > l.floor + 0.5 &&
    Number(a.min_temp ?? 12) <= l.floor && (!a.hvac_action || a.hvac_action === 'heating')
}

export function eligible(l: Load, states: States, now: Date) {
  const timer = states[deadline(l.id)]
  return ready(l, states[l.id]) && (!timer || (timer.state.trim() !== '' && Number(timer.state) === 0 &&
    now.getTime() - Date.parse(timer.last_changed) >= cooldown * 1000))
}

export function preview(plan: Plan, states: States, now: Date) {
  const kw = reading(states[plan.power], true, now.getTime())
  const spent = reading(states[plan.energy], false, now.getTime())
  if (kw === null || spent === null) return null
  const hours = (3600 - now.getMinutes() * 60 - now.getSeconds()) / 3600
  const forecast = spent + Math.max(kw, 0) * hours
  const excessW = (forecast - plan.limit) * 1000 / hours
  const required = Math.max(0, Math.min(Math.ceil(kw * 1000), Math.ceil(excessW - 1e-8)))
  const candidates = plan.loads.filter(l => eligible(l, states, now))
  return { forecast, required, next: required ? candidates[0] : undefined, spent }
}

// Counterfactual only. Hourly totals cannot establish the actual duty cycle of individual loads.
// Replay a flat baseline per observed hour with all selected loads assumed available at its start.
export function replay(plan: Plan, rows: HourlyStatEntry[]) {
  let above = 0, within = 0, count = 0, simulated = 0
  for (const row of rows) {
    if (row.endMs - row.startMs !== 3600000 || !Number.isFinite(row.kwh) || row.kwh < 0) continue
    count++
    if (row.kwh <= plan.limit) { simulated += row.kwh; continue }
    above++
    let spent = 0
    const resumes = plan.loads.map(() => 0)
    const blocked = plan.loads.map(() => 0)
    const demand = () => Math.max(0, row.kwh - plan.loads.reduce((sum, l, i) => sum + (resumes[i] ? l.watts / 1000 : 0), 0))
    for (let minute = 0; minute < 60; minute++) {
      let restoredUrgent = false
      for (let i = 0; i < resumes.length; i++) {
        if (resumes[i] > 0 && resumes[i] <= minute) {
          resumes[i] = 0
          blocked[i] = minute + cooldown / 60
          restoredUrgent = true
        }
      }
      if (!restoredUrgent) {
        const remaining = (60 - minute) / 60
        const forecast = spent + demand() * remaining
        let recover = -1
        plan.loads.forEach((l, i) => {
          if (resumes[i] && forecast + l.watts / 1000 * remaining <= plan.limit - reserve) recover = i
        })
        if (recover >= 0) {
          resumes[recover] = 0
          blocked[recover] = minute + cooldown / 60
        } else if (forecast > plan.limit && demand() > 0) {
          const cut = resumes.findIndex((t, i) => !t && blocked[i] <= minute)
          if (cut >= 0) resumes[cut] = minute + plan.loads[cut].minutes
        }
      }
      spent += demand() / 60
    }
    simulated += spent
    if (spent <= plan.limit + 1e-9) within++
  }
  return { count, above, within, simulated }
}
