import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { CardPlace } from '../types/layout'
import { COLUMNS, GAP_PX, putCard, ROW_PX, rowsFor, type Places } from '../utils/cardGrid'

/** What is held: the card itself, or the edge or corner that changes its size. */
export type Grip = 'move' | 'right' | 'bottom' | 'corner'

const START_PX = 6
const EDGE_PX = 90

export const areaOf = (place: CardPlace) => ({
  gridColumn: `${place.x + 1} / span ${place.w}`,
  gridRow: `${place.y + 1} / span ${place.h}`,
})

const elementOf = (grid: HTMLElement, id: string) =>
  [...grid.children].find((child): child is HTMLElement => child instanceof HTMLElement && child.dataset.cardId === id)

/** The rows that the content of a card needs at a width. */
export function rowsNeeded(grid: HTMLElement, id: string, place: CardPlace): number {
  const card = elementOf(grid, id)
  if (!card) return 1
  const { gridColumn, alignSelf } = card.style
  card.style.gridColumn = areaOf(place).gridColumn
  card.style.alignSelf = 'start'
  const rows = rowsFor(card.offsetHeight)
  card.style.gridColumn = gridColumn
  card.style.alignSelf = alignSelf
  return rows
}

/** Where the rows start, seen from the top of the grid. Below the last one they have their normal height. */
function rowFinder(grid: HTMLElement) {
  const starts = [0]
  for (const size of getComputedStyle(grid).gridTemplateRows.split(' ')) {
    const px = Number.parseFloat(size)
    if (Number.isFinite(px)) starts.push(starts[starts.length - 1] + px + GAP_PX)
  }
  const last = starts.length - 1
  return (px: number) => {
    if (px >= starts[last]) return last + Math.round((px - starts[last]) / (ROW_PX + GAP_PX))
    let row = 0
    while (row < last && Math.abs(starts[row + 1] - px) <= Math.abs(starts[row] - px)) row++
    return row
  }
}

interface Options {
  grid: RefObject<HTMLElement | null>
  places: Places
  minColumnsOf: (id: string) => number
  onPlace: (places: Places) => void
}

/**
 * Move a card or change its size with mouse, pen or finger. The other cards show where they end up on the way.
 * It works on the elements directly, because drawing the whole dashboard for every movement is too slow on tablets.
 */
export function useCardPlacing(options: Options) {
  const latest = useRef(options)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => { latest.current = options })
  useEffect(() => () => stop.current?.(), [])

  return (event: ReactPointerEvent<HTMLElement>, id: string, grip: Grip) => {
    const grid = latest.current.grid.current
    const { places, minColumnsOf } = latest.current
    const from = places[id]
    const card = grid && elementOf(grid, id)
    if (event.button !== 0 || !event.isPrimary || !grid || !card || !from) return
    event.preventDefault()
    event.stopPropagation()
    stop.current?.()

    const pointer = event.pointerId
    const box = card.getBoundingClientRect()
    const start = { x: event.clientX, y: event.clientY }
    const column = (grid.clientWidth + GAP_PX) / COLUMNS
    const rowAt = rowFinder(grid)
    const lowest = document.documentElement.scrollHeight - window.innerHeight
    const minColumns = Math.min(from.w, minColumnsOf(id))
    const needed = new Map<number, number>()
    let at = { x: start.x, y: start.y }
    let result: Places | null = null
    let target = from
    let slot: HTMLElement | null = null
    let frame = 0

    const show = (next: Places) => {
      for (const [other, place] of Object.entries(next)) {
        const element = elementOf(grid, other)
        if (element) Object.assign(element.style, areaOf(place))
      }
    }

    const aim = (): CardPlace => {
      const origin = grid.getBoundingClientRect()
      const dx = at.x - start.x
      const dy = at.y - start.y
      if (grip === 'move') {
        return {
          ...from,
          x: Math.min(COLUMNS - from.w, Math.max(0, Math.round((box.left + dx - origin.left) / column))),
          y: Math.max(0, rowAt(box.top + dy - origin.top)),
        }
      }
      let { w, h } = from
      if (grip !== 'bottom') {
        const right = Math.round((box.right + dx - origin.left + GAP_PX) / column)
        w = Math.min(COLUMNS - from.x, Math.max(minColumns, right - from.x))
      }
      if (grip !== 'right') {
        h = rowAt(box.bottom + dy - origin.top + GAP_PX) - from.y
      }
      if (!needed.has(w)) needed.set(w, rowsNeeded(grid, id, { ...from, w }))
      return { ...from, w, h: Math.max(h, needed.get(w)!) }
    }

    const draw = () => {
      if (slot) card.style.transform = `translate(${at.x - start.x}px, ${at.y - start.y}px)`
      const next = aim()
      if (next.x === target.x && next.y === target.y && next.w === target.w && next.h === target.h) return
      target = next
      result = putCard(places, id, target)
      show(result)
      if (slot) Object.assign(slot.style, areaOf(target))
    }

    // Near the top or bottom of the screen the page follows along.
    const follow = () => {
      const speed = at.y < EDGE_PX ? at.y - EDGE_PX : Math.max(0, at.y - window.innerHeight + EDGE_PX)
      const limit = Math.max(lowest, document.documentElement.scrollHeight - window.innerHeight)
      const next = Math.max(0, Math.min(limit, window.scrollY + speed / 6))
      if (speed && next !== window.scrollY) window.scrollTo({ top: next, behavior: 'instant' })
      draw()
      frame = requestAnimationFrame(follow)
    }

    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointer) return
      at = { x: moved.clientX, y: moved.clientY }
      if (frame || Math.hypot(at.x - start.x, at.y - start.y) < START_PX) return
      if (grip === 'move') {
        // The card leaves the grid and follows the pointer; a frame shows where it lands.
        slot = document.createElement('div')
        slot.className = 'card-slot'
        Object.assign(slot.style, areaOf(from))
        grid.append(slot)
        Object.assign(card.style, {
          position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
        })
      }
      card.dataset.dragging = grip === 'move' ? 'move' : 'size'
      frame = requestAnimationFrame(follow)
    }

    const end = (keep: boolean) => {
      cancelAnimationFrame(frame)
      slot?.remove()
      for (const name of ['position', 'left', 'top', 'width', 'height', 'transform'] as const) card.style[name] = ''
      delete card.dataset.dragging
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', giveUp)
      stop.current = null
      if (result && !keep) show(places)
    }
    const up = (released: PointerEvent) => {
      if (released.pointerId !== pointer) return
      at = { x: released.clientX, y: released.clientY }
      if (frame) draw()
      const landed = result
      end(true)
      if (landed) latest.current.onPlace(landed)
    }
    const giveUp = () => end(false)
    const cancel = (cancelled: PointerEvent) => { if (cancelled.pointerId === pointer) giveUp() }
    const key = (pressed: KeyboardEvent) => {
      if (pressed.key !== 'Escape') return
      pressed.stopPropagation()
      giveUp()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', giveUp)
    stop.current = giveUp
  }
}
