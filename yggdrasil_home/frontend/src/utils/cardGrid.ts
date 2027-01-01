import type { CardPlace, DashboardCardConfig } from '../types/layout'

/** The card grid of a wide screen. Rows are small, so a card can have almost any height. */
export const COLUMNS = 12
export const ROW_PX = 8
export const GAP_PX = 16
const STEP_PX = ROW_PX + GAP_PX
const LAST_ROW = 800
const MAX_ROWS = 100

export type Places = Record<string, CardPlace>
type Size = Pick<CardPlace, 'w' | 'h'>

export const rowsFor = (px: number) => Math.max(1, Math.ceil((px + GAP_PX - 1) / STEP_PX))

/** A light as a small round button. */
export const isCircle = (card: DashboardCardConfig) =>
  Boolean(card.compactButton && card.entityId?.startsWith('light.') && (card.entityStyle === 'toggle' || card.entityStyle === 'aura'))

/** Fewer columns than this and the content no longer fits. */
export function minColumns(card: DashboardCardConfig): number {
  if (isCircle(card)) return 1
  if (card.builtinKind === 'consumers_mini') return 5
  if (card.builtinKind === 'power_throttle' || card.look === 'throttle' || card.entityStyle === 'throttle') return 4
  return 3
}

/** The size of a card that has not been placed. The height is a guess: a row grows when the content needs more. */
export function defaultSize(card: DashboardCardConfig): Size {
  if (isCircle(card)) return { w: 1, h: rowsFor(128) }
  const low = card.builtinKind === 'kpi_strip' || card.builtinKind === 'power_throttle' || card.entityStyle === 'toggle'
  return { w: card.width === 'full' ? COLUMNS : COLUMNS / 2, h: rowsFor(low ? 184 : 340) }
}

const whole = (value: unknown, low: number, high: number) =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value as number))) : null

/** The place in a stored card, moved inside the grid. Null when there is none or it makes no sense. */
export function storedPlace(card: DashboardCardConfig): CardPlace | null {
  const w = whole(card.place?.w, 1, COLUMNS)
  const h = whole(card.place?.h, 1, MAX_ROWS)
  const y = whole(card.place?.y, 0, LAST_ROW)
  if (w === null || h === null || y === null) return null
  const x = whole(card.place?.x, 0, COLUMNS - w)
  return x === null ? null : { x, y, w, h }
}

export const isPlaced = (cards: DashboardCardConfig[]) => cards.some(card => storedPlace(card))

export const overlaps = (a: CardPlace, b: CardPlace) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const inOrder = (a: CardPlace, b: CardPlace) => a.y - b.y || a.x - b.x

/** Moves a card down until it is free of the others. */
function dropBelow(place: CardPlace, taken: CardPlace[]): CardPlace {
  let free = place
  for (let hit = taken.find(other => overlaps(free, other)); hit; hit = taken.find(other => overlaps(free, other))) {
    free = { ...free, y: hit.y + hit.h }
  }
  return free
}

/** No card on top of another. Cards in the way move down, the rest stay, and the first one never moves. */
export function settle(places: Places, firstId?: string): Places {
  const done: Places = {}
  const ids = Object.keys(places).sort((a, b) => (a === firstId ? -1 : b === firstId ? 1 : inOrder(places[a], places[b])))
  for (const id of ids) done[id] = dropBelow(places[id], Object.values(done))
  return done
}

/** Puts one card somewhere. A card in the way takes the place it left if it fits there, or else moves down. */
export function putCard(places: Places, id: string, target: CardPlace): Places {
  const left = places[id]
  const next: Places = { ...places, [id]: target }
  const inTheWay = Object.keys(places).filter(other => other !== id && overlaps(places[other], target))
  if (left && inTheWay.length === 1) {
    const other = places[inTheWay[0]]
    const swapped = { ...other, x: left.x, y: left.y }
    if (other.w <= left.w && other.h <= left.h && !overlaps(swapped, target)) next[inTheWay[0]] = swapped
  }
  return settle(next, id)
}

/** Takes away the empty space above every card. */
export function tidy(places: Places): Places {
  const done: Places = {}
  for (const id of Object.keys(places).sort((a, b) => inOrder(places[a], places[b]))) {
    const taken = Object.values(done)
    const place = { ...places[id] }
    while (place.y > 0 && !taken.some(other => overlaps({ ...place, y: place.y - 1 }, other))) place.y--
    done[id] = place
  }
  return done
}

/** The first free spot, no higher than the lowest row that has a card, so gaps left on purpose stay empty. */
export function freeSpot(places: Places, size: Size): CardPlace {
  const taken = Object.values(places)
  const bottom = Math.max(0, ...taken.map(place => place.y + place.h))
  for (let y = Math.max(0, ...taken.map(place => place.y)); y < bottom; y++) {
    for (let x = 0; x + size.w <= COLUMNS; x++) {
      const spot = { x, y, ...size }
      if (!taken.some(other => overlaps(spot, other))) return spot
    }
  }
  return { x: 0, y: bottom, ...size }
}

/**
 * Places for a view from before cards had one: two columns, filled from the left, as it was shown.
 * With the heights on the screen it looks the same as before.
 */
export function flowPlaces(cards: DashboardCardConfig[], heights: Record<string, number> = {}): Places {
  const places: Places = {}
  let line: DashboardCardConfig[] = []
  let x = 0
  let y = 0
  const endLine = () => {
    y += Math.max(0, ...line.map(card => places[card.id].h))
    line = []
    x = 0
  }
  for (const card of cards) {
    const size = defaultSize(card)
    if (x + size.w > COLUMNS) endLine()
    places[card.id] = { x, y, w: size.w, h: heights[card.id] && !isCircle(card) ? rowsFor(heights[card.id]) : size.h }
    line.push(card)
    x += size.w
  }
  return places
}

/** Where every card in a view goes. Cards without a place come last. */
export function placesOf(cards: DashboardCardConfig[]): Places {
  if (!isPlaced(cards)) return flowPlaces(cards)
  const stored: Places = {}
  for (const card of cards) {
    const place = storedPlace(card)
    if (place) stored[card.id] = place
  }
  const places = settle(stored)
  for (const card of cards) places[card.id] ??= freeSpot(places, defaultSize(card))
  return places
}

const same = (a: CardPlace | undefined, b: CardPlace) => a?.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/**
 * The cards with new places, in reading order: that is the order on phones and for keyboards and screen readers.
 * `width` follows along, so the view still works in a version without places.
 */
export function withPlaces(cards: DashboardCardConfig[], places: Places): DashboardCardConfig[] {
  return cards
    .map(card => {
      const place = places[card.id]
      if (!place || same(card.place, place)) return card
      return { ...card, place, width: place.w > COLUMNS * 0.67 ? 'full' as const : 'half' as const }
    })
    .sort((a, b) => (a.place && b.place ? inOrder(a.place, b.place) : 0))
}

/** A changed card stays where it is. It only gets a new size when it becomes a round button or stops being one. */
export function keepPlace(before: DashboardCardConfig, after: DashboardCardConfig): DashboardCardConfig {
  const place = storedPlace(before)
  if (!place) return after
  const size = isCircle(before) === isCircle(after) ? { w: Math.max(place.w, minColumns(after)), h: place.h } : defaultSize(after)
  return { ...after, place: { ...size, y: place.y, x: Math.min(place.x, COLUMNS - size.w) } }
}
