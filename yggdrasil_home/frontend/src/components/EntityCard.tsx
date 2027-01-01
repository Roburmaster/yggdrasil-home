import { memo } from 'react'
import { isCircle } from '../utils/cardGrid'
import { cardEntityIds } from '../utils/sensors'
import { CustomEntityCard } from './CustomEntityCard'

type Props = React.ComponentProps<typeof CustomEntityCard>

/** "Updated 12 s ago" and the like do not need every second. */
const TICK_MS = 10_000
const tick = (ms: number) => Math.floor(ms / TICK_MS)

/** True when a card would be drawn the same as last time. Most changes in Home Assistant are about other devices. */
export function sameCard(before: Props, after: Props): boolean {
  if (before.card !== after.card || before.serviceBusy !== after.serviceBusy || before.onCallService !== after.onCallService ||
      before.loadHistory !== after.loadHistory || before.showcase.subscribeForecast !== after.showcase.subscribeForecast ||
      before.showcase.assetUrl !== after.showcase.assetUrl) return false
  const ids = cardEntityIds(after.card)
  if (ids.some(id => before.states[id] !== after.states[id])) return false
  if (isCircle(after.card)) return true
  // A player counts the seconds.
  if (ids.some(id => id.startsWith('media_player.'))) return before.nowMs === after.nowMs
  if (tick(before.nowMs) !== tick(after.nowMs)) return false
  // The view from a window and the sky show the sun and the weather.
  return before.states['sun.sun'] === after.states['sun.sun']
}

export const EntityCard = memo(CustomEntityCard, sameCard)
