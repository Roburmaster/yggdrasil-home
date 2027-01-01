import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronsUp, FoldHorizontal, FoldVertical, GripVertical, Pencil, Trash2, Undo2,
  UnfoldHorizontal, UnfoldVertical, X,
} from 'lucide-react'
import { useCardDrag } from '../hooks/useCardDrag'
import { areaOf, rowsNeeded, useCardPlacing } from '../hooks/useCardPlacing'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useLanguage } from '../i18n/LanguageContext'
import type { CardPlace, DashboardCardConfig } from '../types/layout'
import { COLUMNS, flowPlaces, isCircle, isPlaced, minColumns, placesOf, putCard, settle, tidy, type Places } from '../utils/cardGrid'

/** What the frame of a card needs to know about the grid. */
export interface CardSlot {
  className: string
  style?: CSSProperties
  /** Covers the card while cards are placed on a wide screen. */
  cover?: ReactNode
  /** On narrow screens cards are in one column and only change order. */
  onDragStart?: (event: PointerEvent<HTMLElement>) => void
}

interface CardGridProps {
  cards: DashboardCardConfig[]
  editMode: boolean
  titleOf: (card: DashboardCardConfig) => string
  renderCard: (card: DashboardCardConfig, slot: CardSlot, index: number) => ReactNode
  onPlace: (places: Places) => void
  onMoveNextTo: (id: string, targetId: string, before: boolean) => void
  /** Puts back an earlier set of cards. */
  onRestore: (cards: DashboardCardConfig[]) => void
  onEdit: (card: DashboardCardConfig) => void
  onRemove: (card: DashboardCardConfig) => void
}

const UNDO_STEPS = 50
const samePlaces = (a: Places, b: Places) =>
  Object.keys(a).every(id => b[id] && a[id].x === b[id].x && a[id].y === b[id].y && a[id].w === b[id].w && a[id].h === b[id].h)

/** Every change to the cards of a view since editing started. */
function useUndo(cards: DashboardCardConfig[], active: boolean, restore: (cards: DashboardCardConfig[]) => void) {
  const [past, setPast] = useState<DashboardCardConfig[][]>([])
  const last = useRef(cards)
  const undoing = useRef(false)
  useEffect(() => {
    const before = last.current
    last.current = cards
    if (!active) return setPast(steps => (steps.length ? [] : steps))
    if (before === cards) return
    if (undoing.current) undoing.current = false
    else setPast(steps => [...steps.slice(1 - UNDO_STEPS), before])
  }, [cards, active])

  return {
    canUndo: active && past.length > 0,
    undo: () => {
      if (!past.length) return
      undoing.current = true
      setPast(past.slice(0, -1))
      restore(past[past.length - 1])
    },
  }
}

export function CardGrid({ cards, editMode, titleOf, renderCard, onPlace, onMoveNextTo, onRestore, onEdit, onRemove }: CardGridProps) {
  const { t } = useLanguage()
  const g = t.grid
  const wide = useMediaQuery('(min-width: 1024px)')
  const placing = editMode && wide
  const placed = isPlaced(cards)
  const grid = useRef<HTMLDivElement>(null)
  const refocus = useRef<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  /** Places as they are on the screen, before the first change is saved. */
  const [draft, setDraft] = useState<{ cards: DashboardCardConfig[]; places: Places } | null>(null)
  const stored = useMemo(() => placesOf(cards), [cards])
  const places = placing && draft?.cards === cards ? draft.places : stored
  const fixed = wide && (placed || (placing && draft?.cards === cards))
  const selected = placing ? cards.find(card => card.id === selectedId) : undefined
  const { canUndo, undo } = useUndo(cards, editMode, onRestore)

  const startReorder = useCardDrag(onMoveNextTo)
  const startPlacing = useCardPlacing({
    grid, places,
    onPlace: next => { if (!samePlaces(next, places)) onPlace(next) },
    minColumnsOf: id => minColumns(cards.find(card => card.id === id)!),
  })

  // Editing starts from what is on the screen: old views get their measured heights, and cards that
  // need more room than they were given get it, so that all rows are equally high.
  useLayoutEffect(() => {
    const element = grid.current
    if (!placing || !element) return setDraft(null)
    let next: Places
    if (!isPlaced(cards)) {
      next = flowPlaces(cards, Object.fromEntries([...element.children].flatMap(child =>
        child instanceof HTMLElement && child.dataset.cardId ? [[child.dataset.cardId, child.offsetHeight]] : [])))
    } else {
      next = {}
      for (const [id, place] of Object.entries(stored)) {
        next[id] = { ...place, h: Math.max(place.h, rowsNeeded(element, id, place)) }
      }
      next = settle(next)
      if (samePlaces(next, stored)) return setDraft(null)
    }
    setDraft({ cards, places: next })
  }, [placing, cards, stored])

  // A moved card can change places in the document, and then loses focus.
  useLayoutEffect(() => {
    if (!refocus.current) return
    grid.current?.querySelector<HTMLElement>(`[data-cover="${CSS.escape(refocus.current)}"]`)?.focus({ preventScroll: true })
    refocus.current = null
  }, [cards])

  useEffect(() => {
    if (!editMode) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      const field = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')
      if (field) return
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      } else if (event.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** One step with a key or a button. */
  const change = (card: DashboardCardConfig, by: Partial<CardPlace>, focus = false) => {
    const from = places[card.id]
    if (!from || !grid.current) return
    const w = Math.max(Math.min(from.w, minColumns(card)), Math.min(COLUMNS - from.x, from.w + (by.w ?? 0)))
    const to = {
      w,
      x: Math.max(0, Math.min(COLUMNS - w, from.x + (by.x ?? 0))),
      y: Math.max(0, from.y + (by.y ?? 0)),
      h: from.h,
    }
    if (by.w || by.h) to.h = Math.max(from.h + (by.h ?? 0), rowsNeeded(grid.current, card.id, to))
    if (samePlaces({ card: to }, { card: from })) return
    if (focus) refocus.current = card.id
    onPlace(putCard(places, card.id, to))
  }

  const onKeyDown = (event: KeyboardEvent, card: DashboardCardConfig) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key]
    if (step) {
      event.preventDefault()
      setSelectedId(card.id)
      change(card, event.shiftKey ? { w: step[0], h: step[1] } : { x: step[0], y: step[1] }, true)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setSelectedId(card.id === selectedId ? null : card.id)
    }
  }

  const describe = (card: DashboardCardConfig) => {
    const place = places[card.id]
    return `${titleOf(card)}. ${g.position(place.x + 1, place.y + 1, place.w, place.h)}`
  }

  const cover = (card: DashboardCardConfig) => {
    const active = card.id === selectedId
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          data-cover={card.id}
          aria-pressed={active}
          aria-label={describe(card)}
          aria-describedby="card-grid-help"
          title={titleOf(card)}
          onKeyDown={event => onKeyDown(event, card)}
          onClick={() => setSelectedId(card.id)}
          // A finger scrolls the page until the card has been chosen.
          onPointerDown={event => { if (event.pointerType !== 'touch' || active) startPlacing(event, card.id, 'move') }}
          className={`card-cover absolute inset-0 z-20 rounded-2xl cursor-grab select-none outline-none ring-inset transition-shadow focus-visible:ring-2 focus-visible:ring-white ${
            active ? 'ring-2 ring-cyan-400 bg-cyan-400/10 touch-none' : 'ring-1 ring-cyan-500/35 hover:ring-cyan-400/80 bg-cyan-500/[0.03]'
          }`}
        >
          <span aria-hidden="true" className="absolute top-1 left-1/2 -translate-x-1/2 rounded-md bg-slate-900/90 border border-slate-700/80 px-1 text-slate-300">
            <GripVertical className="w-3.5 h-3.5 rotate-90" />
          </span>
        </div>
        {(['right', 'bottom', 'corner'] as const).map(grip => (
          <span
            key={grip}
            aria-hidden="true"
            data-grip={grip}
            data-active={active || undefined}
            onPointerDown={event => { setSelectedId(card.id); startPlacing(event, card.id, grip) }}
            className="card-grip"
          />
        ))}
      </>
    )
  }

  const tool = 'min-w-10 h-10 px-2 rounded-lg flex items-center justify-center bg-slate-800 text-slate-200 hover:text-white hover:bg-slate-700 disabled:opacity-30 cursor-pointer disabled:cursor-default'
  const tools = (card: DashboardCardConfig, place: CardPlace) => [
    { name: g.left, icon: ArrowLeft, by: { x: -1 }, off: place.x === 0 },
    { name: g.right, icon: ArrowRight, by: { x: 1 }, off: place.x + place.w >= COLUMNS },
    { name: g.up, icon: ArrowUp, by: { y: -1 }, off: place.y === 0 },
    { name: g.down, icon: ArrowDown, by: { y: 1 }, off: false },
    { name: g.narrower, icon: FoldHorizontal, by: { w: -1 }, off: place.w <= minColumns(card) },
    { name: g.wider, icon: UnfoldHorizontal, by: { w: 1 }, off: place.x + place.w >= COLUMNS },
    { name: g.lower, icon: FoldVertical, by: { h: -1 }, off: false },
    { name: g.taller, icon: UnfoldVertical, by: { h: 1 }, off: false },
  ]

  return (
    <>
      {editMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p id="card-grid-help" className="text-xs text-slate-400 max-w-3xl">{placing ? g.help : placed ? g.narrowPlaced : g.narrow}</p>
          <div className="flex gap-1.5">
            <button type="button" disabled={!canUndo} onClick={undo} className={`${tool} text-xs font-medium gap-1.5 px-3`}>
              <Undo2 className="w-4 h-4" />{g.undo}
            </button>
            {placing && (
              <button
                type="button"
                title={g.tidyHint}
                onClick={() => { const next = tidy(places); if (!samePlaces(next, places)) onPlace(next) }}
                className={`${tool} text-xs font-medium gap-1.5 px-3`}
              >
                <ChevronsUp className="w-4 h-4" />{g.tidy}
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={grid}
        data-card-grid={placing ? 'placing' : ''}
        className={`grid gap-4 items-stretch grid-cols-4 lg:grid-cols-12 ${fixed ? 'auto-rows-[minmax(8px,auto)]' : ''} ${selected ? 'pb-24' : ''}`}
      >
        {cards.map((card, index) => renderCard(card, {
          className: fixed ? '' : isCircle(card)
            ? editMode && !wide ? 'col-span-4' : 'col-span-1'
            : `col-span-4 ${card.width === 'full' ? 'lg:col-span-12' : 'lg:col-span-6'}`,
          style: fixed ? areaOf(places[card.id]) : undefined,
          cover: placing ? cover(card) : undefined,
          onDragStart: editMode && !wide ? startReorder : undefined,
        }, index))}
      </div>

      {selected && places[selected.id] && (
        <div
          role="toolbar"
          aria-label={titleOf(selected)}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[70] max-w-[calc(100vw-1.5rem)] flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-950/95 p-2 shadow-2xl"
        >
          <span className="px-2 max-w-52 truncate text-xs font-semibold text-cyan-200">{titleOf(selected)}</span>
          {tools(selected, places[selected.id]).map(({ name, icon: Icon, by, off }) => (
            <button key={name} type="button" title={name} aria-label={name} disabled={off} onClick={() => change(selected, by)} className={tool}>
              <Icon className="w-4 h-4" />
            </button>
          ))}
          <button type="button" title={t.editCard} aria-label={t.editCard} onClick={() => onEdit(selected)} className={tool}>
            <Pencil className="w-4 h-4 text-cyan-300" />
          </button>
          <button type="button" title={t.removeCard} aria-label={t.removeCard} onClick={() => { setSelectedId(null); onRemove(selected) }} className={tool}>
            <Trash2 className="w-4 h-4 text-rose-300" />
          </button>
          <button type="button" title={g.close} aria-label={g.close} onClick={() => setSelectedId(null)} className={tool}>
            <X className="w-4 h-4" />
          </button>
          <span role="status" className="sr-only">{describe(selected)}</span>
        </div>
      )}
    </>
  )
}
