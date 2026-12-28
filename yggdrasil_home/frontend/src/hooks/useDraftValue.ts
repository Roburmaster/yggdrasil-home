import { useEffect, useRef, useState } from 'react'

const SEND_DELAY_MS = 250
// How long the chosen value is shown while waiting for Home Assistant to report it.
const HOLD_MS = 2500

export interface DraftValue {
  /** The value being chosen, otherwise the reported one. */
  shown: number | null
  /** Choose a value. It is sent when no new choice follows shortly, or on flush. */
  change: (value: number) => void
  flush: () => void
  cancel: () => void
}

/** Local value for sliders and steppers, so that only the final choice is sent to the device. */
export function useDraftValue(
  reported: number | null,
  onCommit: (value: number) => void,
  delayMs = SEND_DELAY_MS
): DraftValue {
  const [draft, setDraft] = useState<number | null>(null)
  const pending = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const flush = () => {
    if (pending.current === null) return
    const value = pending.current
    pending.current = null
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setDraft(null), HOLD_MS)
    onCommit(value)
  }
  const change = (value: number) => {
    pending.current = value
    setDraft(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, delayMs)
  }
  const cancel = () => {
    if (pending.current === null) return
    pending.current = null
    clearTimeout(timer.current)
    setDraft(null)
  }

  return { shown: draft ?? reported, change, flush, cancel }
}
