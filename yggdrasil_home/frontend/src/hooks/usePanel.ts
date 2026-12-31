import { useCallback, useEffect, useState } from 'react'
import { closeViews, keepViewOpen, watchProject } from '../services/serverSync'
import type { DashboardCardConfig, DashboardViewConfig } from '../types/layout'
import { isNight, type PanelOptions } from '../utils/userAccess'

const RELOCK_AFTER = 2 * 60_000
const KEEP_EVERY = 4 * 60_000
const BRIGHT_FOR = 30_000 // after a touch at night

/** How a paired wall tablet behaves when nobody touches it. Does nothing without `options`. */
export function usePanel(options: PanelOptions | undefined, now: Date) {
  const [touchedAt, setTouchedAt] = useState(() => Date.now())
  const idle = Math.max(0, now.getTime() - touchedAt)

  useEffect(() => {
    const touched = (event: Event) => {
      // The clock handles its own touch, so that it never reaches the page below.
      if (event.target instanceof Element && event.target.closest('[data-panel-clock]')) return
      setTouchedAt(Date.now())
    }
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    for (const name of events) window.addEventListener(name, touched, { passive: true })
    return () => { for (const name of events) window.removeEventListener(name, touched) }
  }, [])

  useEffect(() => watchProject(), [])

  const away = Boolean(options?.idleMinutes) && idle >= options!.idleMinutes * 60_000
  return {
    idle,
    /** Long enough without touch to go back to the start view. */
    away,
    clock: away && Boolean(options?.clock),
    dimmed: Boolean(options) && isNight(options!.nightFrom, options!.nightTo, now) && idle >= BRIGHT_FOR,
    wake: useCallback(() => setTouchedAt(Date.now()), []),
  }
}

/** The view that has been opened with its PIN. It closes when it is left or not touched. */
export function useOpenedView(activeTab: string, idle: number) {
  const [opened, setOpened] = useState<{ id: string; cards: DashboardCardConfig[] } | null>(null)
  const id = opened?.id
  const expired = idle >= RELOCK_AFTER

  useEffect(() => {
    if (!id || (id === activeTab && !expired)) return
    setOpened(null)
    void closeViews()
  }, [id, activeTab, expired])

  useEffect(() => {
    if (!id) return
    const timer = setInterval(() => {
      void keepViewOpen(id).then(kept => { if (!kept) setOpened(null) })
    }, KEEP_EVERY)
    return () => clearInterval(timer)
  }, [id])

  const reveal = (view: DashboardViewConfig): DashboardViewConfig =>
    view.locked && opened?.id === view.id ? { ...view, cards: opened.cards, locked: false } : view
  return { reveal, setOpened }
}
