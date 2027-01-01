import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { dropPlace, type DropPlace } from '../utils/cardDrag'

const START_PX = 6
const EDGE_PX = 90
const GAP_PX = 8

/**
 * Drag a card with mouse, pen or finger. The card follows the pointer and a line shows where it lands.
 * It works on the elements directly, because drawing the whole dashboard for every movement is too slow on tablets.
 */
export function useCardDrag(onDrop: (id: string, targetId: string, before: boolean) => void) {
  const drop = useRef(onDrop)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => { drop.current = onDrop })
  useEffect(() => () => stop.current?.(), [])

  return (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button')) return
    const card = event.currentTarget.closest<HTMLElement>('[data-card-id]')
    const grid = card?.parentElement
    if (!card || !grid) return
    event.preventDefault()
    stop.current?.()

    const id = card.dataset.cardId!
    const pointer = event.pointerId
    const start = { x: event.clientX, y: event.clientY, scroll: window.scrollY }
    const own = card.getBoundingClientRect()
    const lowest = document.documentElement.scrollHeight - window.innerHeight
    let at = { x: start.x, y: start.y }
    let place: DropPlace | null = null
    let line: HTMLElement | null = null
    let frame = 0

    const draw = () => {
      const scrolled = window.scrollY - start.scroll
      card.style.transform = `translate(${at.x - start.x}px, ${at.y - start.y + scrolled}px)`
      const boxes = [...grid.querySelectorAll<HTMLElement>(':scope > [data-card-id]')].map(element => {
        const box = element === card ? { left: own.left, top: own.top - scrolled, width: own.width, height: own.height } : element.getBoundingClientRect()
        return { id: element.dataset.cardId!, left: box.left, top: box.top, width: box.width, height: box.height }
      })
      place = dropPlace(at.x, at.y, boxes, id, grid.clientWidth)
      const target = boxes.find(box => box.id === place?.id)
      if (!line) return
      line.hidden = !target
      if (!target || !place) return
      Object.assign(line.style, place.beside
        ? { left: `${(place.before ? target.left - GAP_PX : target.left + target.width + GAP_PX) - 2}px`, top: `${target.top}px`, width: '4px', height: `${target.height}px` }
        : { left: `${target.left}px`, top: `${(place.before ? target.top - GAP_PX : target.top + target.height + GAP_PX) - 2}px`, width: `${target.width}px`, height: '4px' })
    }
    // Near the top or bottom of the screen the page follows along.
    const follow = () => {
      const speed = at.y < EDGE_PX ? at.y - EDGE_PX : Math.max(0, at.y - window.innerHeight + EDGE_PX)
      const next = Math.max(0, Math.min(lowest, window.scrollY + speed / 6))
      if (speed && next !== window.scrollY) window.scrollTo({ top: next, behavior: 'instant' })
      draw()
      frame = requestAnimationFrame(follow)
    }
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointer) return
      at = { x: moved.clientX, y: moved.clientY }
      if (line || Math.hypot(at.x - start.x, at.y - start.y) < START_PX) return
      line = document.createElement('div')
      line.className = 'card-drop-line'
      document.body.append(line)
      card.dataset.dragging = 'true'
      frame = requestAnimationFrame(follow)
    }
    const end = () => {
      cancelAnimationFrame(frame)
      line?.remove()
      card.style.transform = ''
      delete card.dataset.dragging
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', end)
      stop.current = null
    }
    const up = (released: PointerEvent) => {
      if (released.pointerId !== pointer) return
      at = { x: released.clientX, y: released.clientY }
      if (line) draw()
      const landed = line ? place : null
      end()
      if (landed) drop.current(id, landed.id, landed.before)
    }
    const cancel = (cancelled: PointerEvent) => { if (cancelled.pointerId === pointer) end() }
    const key = (pressed: KeyboardEvent) => { if (pressed.key === 'Escape') end() }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', end)
    stop.current = end
  }
}
