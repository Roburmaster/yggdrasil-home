import type { HAEntityState } from '../types/ha'

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** What a thermostat measures, is set to and supports, from the attributes Home Assistant reports. */
export function climateInfo(entity: HAEntityState | undefined) {
  const a = entity?.attributes ?? {}
  const mode = entity?.state ?? 'unavailable'
  const available = mode !== 'unavailable' && mode !== 'unknown'
  const modes = Array.isArray(a.hvac_modes) ? a.hvac_modes.map(String) : []
  const min = number(a.min_temp) ?? 7
  const max = number(a.max_temp) ?? 35
  const step = number(a.target_temp_step)
  return {
    available,
    isOn: available && mode !== 'off',
    mode,
    modes,
    /** The mode used when turning on. */
    onMode: modes.includes('heat') || !modes.length ? 'heat' : modes.find((m) => m !== 'off') ?? 'heat',
    action: typeof a.hvac_action === 'string' ? a.hvac_action : null,
    measured: number(a.current_temperature),
    target: number(a.temperature),
    low: number(a.target_temp_low),
    high: number(a.target_temp_high),
    min,
    max,
    step: step !== null && step > 0 ? step : 0.5,
  }
}

/** One step up or down, on the thermostat's own steps and within its limits. */
export function stepTemperature(value: number, direction: 1 | -1, { min, max, step }: { min: number; max: number; step: number }) {
  const next = Math.round((value + direction * step) / step) * step
  return Number(Math.min(max, Math.max(min, next)).toFixed(2))
}
