import { describe, expect, it } from 'vitest'
import { dropPlace, moveNextTo } from '../cardDrag'
import { lookOf, looksFor } from '../meterLook'

const boxes = [
  { id: 'a', left: 0, top: 0, width: 490, height: 300 },
  { id: 'b', left: 510, top: 0, width: 490, height: 300 },
  { id: 'c', left: 0, top: 320, width: 1000, height: 200 },
]

describe('dragging cards', () => {
  it('lands beside half-width cards and above or below full-width ones', () => {
    expect(dropPlace(600, 100, boxes, 'a', 1000)).toEqual({ id: 'b', before: true, beside: true })
    expect(dropPlace(900, 100, boxes, 'a', 1000)).toEqual({ id: 'b', before: false, beside: true })
    expect(dropPlace(900, 340, boxes, 'a', 1000)).toEqual({ id: 'c', before: true, beside: false })
    expect(dropPlace(100, 900, boxes, 'a', 1000)).toEqual({ id: 'c', before: false, beside: false })
  })

  it('stays when it is let go over its own place', () => {
    expect(dropPlace(200, 100, boxes, 'a', 1000)).toBeNull()
  })

  it('moves one card and keeps the order of the rest', () => {
    const ids = (id: string, target: string, before: boolean) => moveNextTo(boxes, id, target, before).map(box => box.id).join('')
    expect(ids('a', 'c', false)).toBe('bca')
    expect(ids('c', 'a', true)).toBe('cab')
    expect(ids('a', 'b', true)).toBe('abc')
    expect(ids('a', 'gone', true)).toBe('abc')
  })
})

describe('meter looks', () => {
  it('keeps the look of cards from before it could be chosen', () => {
    const card = { id: 'x', type: 'builtin', width: 'half' } as const
    expect(lookOf({ ...card, builtinKind: 'power_gauge' })).toBe('arc')
    expect(lookOf({ ...card, builtinKind: 'power_throttle' })).toBe('throttle')
    expect(lookOf({ ...card, builtinKind: 'power_gauge', look: 'core' })).toBe('core')
  })

  it('offers the 24-hour ring only with a main meter sensor', () => {
    expect(looksFor('power_gauge', true)).toContain('day')
    expect(looksFor('power_gauge', false)).not.toContain('day')
    expect(looksFor('elvia', true)).toEqual([])
  })
})
