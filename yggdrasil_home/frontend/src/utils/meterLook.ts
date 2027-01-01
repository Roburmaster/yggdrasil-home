import type { BuiltinCardKind, DashboardCardConfig, MeterLook } from '../types/layout'

/** The looks a built-in card can have. Empty for cards that are not a meter. */
export function looksFor(kind: BuiltinCardKind, hasPowerSensor: boolean): MeterLook[] {
  if (kind === 'forecast_gauge') return ['core', 'arc', 'throttle']
  if (kind === 'power_gauge' || kind === 'power_throttle') return hasPowerSensor ? ['core', 'arc', 'throttle', 'day'] : ['core', 'arc', 'throttle']
  if (kind === 'clock') return ['digital', 'analog']
  return []
}

/** Cards from before the look could be chosen keep the one they had. */
export const lookOf = (card: DashboardCardConfig): MeterLook => card.look ?? (card.builtinKind === 'power_throttle' ? 'throttle' : card.builtinKind === 'clock' ? 'digital' : 'arc')
