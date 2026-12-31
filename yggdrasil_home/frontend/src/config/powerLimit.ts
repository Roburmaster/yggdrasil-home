import { createContext, useContext } from 'react'

/** The limit of installations from before it could be chosen. New ones start without a limit. */
export const EARLIER_LIMIT_KW = 5

export interface PowerGoals {
  limitKw: number
  limitW: number
  /** From here the main meter is shown as close to the limit. */
  warnW: number
  /** A little below the limit, per clock hour. */
  targetKwh: number
  cutForecastKwh: number
  cutHourlyKwh: number
  resetForecastKwh: number
  nearForecastKwh: number
  nearHourlyKwh: number
  /** The end of the gauges. */
  scaleKw: number
}

export const NO_LIMIT_SCALE_KW = 8

export const validLimit = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 100

const tenth = (value: number) => Math.round(value * 10) / 10

export function powerGoals(limitKw: number | null): PowerGoals | null {
  if (!validLimit(limitKw)) return null
  return {
    limitKw,
    limitW: Math.round(limitKw * 1000),
    warnW: Math.round(limitKw * 840),
    targetKwh: tenth(limitKw - 0.1),
    cutForecastKwh: tenth(limitKw * 0.92),
    cutHourlyKwh: tenth(limitKw * 0.88),
    resetForecastKwh: tenth(limitKw * 0.66),
    nearForecastKwh: tenth(limitKw * 0.84),
    nearHourlyKwh: tenth(limitKw * 0.8),
    scaleKw: Math.max(NO_LIMIT_SCALE_KW, Math.ceil(limitKw * 1.6)),
  }
}

/** What the server has stored: a limit, no limit, or nothing in installations from before it could be chosen. */
export function storedLimit(stored: unknown): number | null {
  if (stored === undefined) return EARLIER_LIMIT_KW
  const value = (stored as { limitKw?: unknown } | null)?.limitKw
  return validLimit(value) ? value : null
}

export const PowerGoalsContext = createContext<PowerGoals | null>(powerGoals(EARLIER_LIMIT_KW))

/** Null when no limit is chosen. */
export const usePowerGoals = () => useContext(PowerGoalsContext)

/** Color of the main meter. */
export const powerToneFor = (watts: number | null, goals: PowerGoals | null) =>
  watts === null || !goals ? 'cyan' : watts >= goals.limitW ? 'rose' : watts >= goals.warnW ? 'amber' : 'cyan'

export const mainMeterColor = (watts: number, goals: PowerGoals | null) =>
  ({ cyan: '#22d3ee', amber: '#f59e0b', rose: '#f43f5e' })[powerToneFor(watts, goals)]
