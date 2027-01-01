import { useCallback, useEffect, useRef, useState } from 'react'

export const LONG_PRESS_MS = 420
export const MOVE_CANCEL_PX = 10

interface UseLongPressOptions {
  onTap: () => void
  onLongPress: () => void
  disabledTap?: boolean
  disabledLongPress?: boolean
  delayMs?: number
  moveThresholdPx?: number
}

/**
 * Distinguishes short tap/click from a sustained hold (long press) across touch and mouse:
 * - Short tap (< delayMs, movement <= moveThresholdPx): calls onTap.
 * - Long press (>= delayMs, movement <= moveThresholdPx): calls onLongPress and suppresses tap on release.
 * - Scrolling / dragging (> moveThresholdPx): cancels both tap and long press cleanly.
 */
export function useLongPress({
  onTap,
  onLongPress,
  disabledTap = false,
  disabledLongPress = false,
  delayMs = LONG_PRESS_MS,
  moveThresholdPx = MOVE_CANCEL_PX,
}: UseLongPressOptions) {
  const [holding, setHolding] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activePointerRef = useRef<number | null>(null)
  const startRef = useRef<{ x: number; y: number } | null>(null)
  const longPressedRef = useRef(false)
  const movedRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const reset = useCallback(() => {
    clearTimer()
    activePointerRef.current = null
    startRef.current = null
    setHolding(false)
  }, [clearTimer])

  useEffect(() => clearTimer, [clearTimer])

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Ignore secondary mouse buttons (right-click is handled via onContextMenu)
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
      clearTimer()
      activePointerRef.current = e.pointerId
      startRef.current = { x: e.clientX, y: e.clientY }
      longPressedRef.current = false
      movedRef.current = false

      if (!disabledLongPress) {
        setHolding(true)
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          longPressedRef.current = true
          setHolding(false)
          try {
            navigator.vibrate?.(15)
          } catch {
            // Vibration API is optional
          }
          onLongPress()
        }, delayMs)
      }
    },
    [clearTimer, delayMs, disabledLongPress, onLongPress]
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (activePointerRef.current !== e.pointerId || !startRef.current) return
      const dx = e.clientX - startRef.current.x
      const dy = e.clientY - startRef.current.y
      if (Math.hypot(dx, dy) > moveThresholdPx) {
        movedRef.current = true
        reset()
      }
    },
    [moveThresholdPx, reset]
  )

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (activePointerRef.current !== e.pointerId) return
      const wasLongPress = longPressedRef.current
      const wasMoved = movedRef.current
      reset()
      if (!wasLongPress && !wasMoved && !disabledTap) {
        onTap()
      }
    },
    [disabledTap, onTap, reset]
  )

  const onPointerCancel = useCallback(
    (e: React.PointerEvent) => {
      if (activePointerRef.current !== e.pointerId) return
      reset()
    },
    [reset]
  )

  const onPointerLeave = useCallback(
    (e: React.PointerEvent) => {
      if (activePointerRef.current !== e.pointerId) return
      if (e.pointerType === 'mouse') {
        movedRef.current = true
        reset()
      }
    },
    [reset]
  )

  // Without this the finger that opened the details also presses whatever appeared under it.
  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (longPressedRef.current && e.cancelable) e.preventDefault()
  }, [])

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (disabledLongPress) return
      e.preventDefault()
      // Android also sends this during a long press that has already been handled.
      if (longPressedRef.current && activePointerRef.current !== null) return
      longPressedRef.current = activePointerRef.current !== null
      clearTimer()
      setHolding(false)
      onLongPress()
    },
    [clearTimer, disabledLongPress, onLongPress]
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.shiftKey) {
        if (!disabledLongPress) {
          e.preventDefault()
          onLongPress()
        }
        return
      }
      if (e.key === 'ContextMenu') {
        if (!disabledLongPress) {
          e.preventDefault()
          onLongPress()
        }
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        if (!disabledTap && !e.repeat) onTap()
      }
    },
    [disabledLongPress, disabledTap, onLongPress, onTap]
  )

  return {
    holding,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
      onTouchEnd,
      onContextMenu,
      onKeyDown,
    },
  }
}
