import { describe, expect, it } from 'vitest'
import type { DashboardCardConfig } from '../../types/layout'
import {
  COLUMNS, defaultSize, flowPlaces, freeSpot, isPlaced, keepPlace, overlaps, placesOf, putCard, rowsFor, settle, storedPlace, tidy, withPlaces, type Places,
} from '../cardGrid'

const card = (id: string, more: Partial<DashboardCardConfig> = {}): DashboardCardConfig =>
  ({ id, type: 'entity', entityId: 'sensor.demo', entityStyle: 'stat', width: 'half', ...more })
const circle = (id: string, more: Partial<DashboardCardConfig> = {}) =>
  card(id, { entityId: 'light.demo', entityStyle: 'toggle', compactButton: true, ...more })
const free = (places: Places) => {
  const all = Object.values(places)
  return all.every((a, i) => all.every((b, j) => i === j || !overlaps(a, b)))
}

describe('views from before cards had a place', () => {
  const cards = [card('a'), card('b'), card('c', { width: 'full' }), card('d'), card('e', { width: 'full' })]

  it('look the same: two columns, with the heights from the screen', () => {
    const places = flowPlaces(cards, { a: 320, b: 320, c: 176, d: 200, e: 104 })
    expect(places).toEqual({
      a: { x: 0, y: 0, w: 6, h: 14 }, b: { x: 6, y: 0, w: 6, h: 14 },
      c: { x: 0, y: 14, w: 12, h: 8 },
      d: { x: 0, y: 22, w: 6, h: 9 },
      e: { x: 0, y: 31, w: 12, h: 5 },
    })
  })

  it('are not changed by being read', () => {
    expect(isPlaced(cards)).toBe(false)
    expect(Object.keys(placesOf(cards))).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(cards.every(item => !item.place)).toBe(true)
  })

  it('keep round light buttons side by side', () => {
    const places = flowPlaces([circle('a'), circle('b'), circle('c')])
    expect([places.a.x, places.b.x, places.c.x]).toEqual([0, 1, 2])
    expect(places.a.w).toBe(1)
  })
})

it('counts rows with the gaps between them', () => {
  expect([8, 32, 33, 56, 80, 82].map(rowsFor)).toEqual([1, 2, 2, 3, 4, 5])
})

describe('placing cards', () => {
  const places: Places = {
    a: { x: 0, y: 0, w: 6, h: 4 }, b: { x: 6, y: 0, w: 6, h: 4 }, c: { x: 0, y: 4, w: 12, h: 2 }, d: { x: 3, y: 20, w: 3, h: 3 },
  }

  it('leaves a gap where the user wants one', () => {
    const next = putCard(places, 'd', { x: 9, y: 30, w: 3, h: 3 })
    expect(next).toEqual({ ...places, d: { x: 9, y: 30, w: 3, h: 3 } })
  })

  it('lets two cards change places', () => {
    const next = putCard(places, 'a', { x: 6, y: 0, w: 6, h: 4 })
    expect(next).toEqual({ ...places, a: places.b, b: places.a })
  })

  it('moves only the cards in the way, and never the one that is held', () => {
    const next = putCard(places, 'd', { x: 6, y: 2, w: 3, h: 3 })
    expect(next.d).toEqual({ x: 6, y: 2, w: 3, h: 3 })
    expect(next.a).toEqual(places.a)
    expect(next.b.y).toBe(5)
    expect(next.c.y).toBe(9)
    expect(free(next)).toBe(true)
  })

  it('makes room for a card that grows', () => {
    const next = putCard(places, 'a', { x: 0, y: 0, w: 8, h: 10 })
    expect(next.a).toEqual({ x: 0, y: 0, w: 8, h: 10 })
    expect(free(next)).toBe(true)
  })

  it('never puts cards on top of each other', () => {
    let seed = 7
    const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below
    let now: Places = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, { x: (i % 4) * 3, y: Math.floor(i / 4) * 5, w: 3, h: 5 }]))
    for (let i = 0; i < 300; i++) {
      const w = 1 + random(COLUMNS)
      now = putCard(now, `k${random(12)}`, { x: random(COLUMNS - w + 1), y: random(40), w, h: 1 + random(12) })
      if (i % 10 === 0) now = tidy(now)
      expect(free(now)).toBe(true)
    }
  })

  it('tidies up without changing columns or order', () => {
    expect(tidy(places)).toEqual({ ...places, d: { x: 3, y: 6, w: 3, h: 3 } })
  })
})

describe('new cards', () => {
  it('stand beside the last card when there is room, and do not fill gaps higher up', () => {
    const places: Places = { a: { x: 6, y: 0, w: 6, h: 4 }, b: { x: 0, y: 4, w: 3, h: 6 } }
    expect(freeSpot(places, { w: 3, h: 6 })).toEqual({ x: 3, y: 4, w: 3, h: 6 })
    expect(freeSpot(places, { w: 12, h: 6 })).toEqual({ x: 0, y: 10, w: 12, h: 6 })
    expect(freeSpot({}, { w: 6, h: 6 })).toEqual({ x: 0, y: 0, w: 6, h: 6 })
  })

  it('get a place after the placed ones', () => {
    const places = placesOf([card('new'), card('old', { place: { x: 0, y: 0, w: 6, h: 9 } })])
    expect(places.old).toEqual({ x: 0, y: 0, w: 6, h: 9 })
    expect(places.new).toEqual({ x: 6, y: 0, w: 6, h: defaultSize(card('new')).h })
  })
})

describe('stored places', () => {
  it('are moved inside the grid, and ignored when they make no sense', () => {
    expect(storedPlace(card('a', { place: { x: 11, y: -4, w: 6, h: 3.4 } }))).toEqual({ x: 6, y: 0, w: 6, h: 3 })
    expect(storedPlace(card('a', { place: { x: 0, y: 0, w: 'wide', h: 3 } as never }))).toBeNull()
    expect(storedPlace(card('a', { place: null as never }))).toBeNull()
  })

  it('never overlap on the screen, whatever was stored', () => {
    const place = { x: 0, y: 0, w: 6, h: 4 }
    expect(free(placesOf([card('a', { place }), card('b', { place }), card('c', { place })]))).toBe(true)
    expect(settle({ a: place, b: place }, 'b').b).toEqual(place)
  })

  it('give the reading order, and a width for older versions', () => {
    const next = withPlaces([card('a'), card('b')], { a: { x: 0, y: 9, w: 12, h: 3 }, b: { x: 4, y: 0, w: 4, h: 3 } })
    expect(next.map(item => [item.id, item.width])).toEqual([['b', 'half'], ['a', 'full']])
  })

  it('follow a card that is edited', () => {
    const before = circle('a', { place: { x: 10, y: 5, w: 1, h: 6 } })
    expect(keepPlace(before, circle('a', { customTitle: 'Hall' })).place).toEqual(before.place)
    const big = keepPlace(before, card('a', { entityId: 'light.demo', entityStyle: 'toggle' }))
    expect(big.place).toMatchObject({ x: 6, y: 5, w: 6 })
    expect(keepPlace(card('a'), card('a')).place).toBeUndefined()
  })
})
