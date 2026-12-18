import { describe, expect, it } from 'vitest'
import {
  classifyDomain,
  createDemoLogbookEvents,
  formatActivityAsText,
  normalizeLogbookEvents,
} from '../activityLog'
import type { HAEntityState, HALogbookEvent } from '../../types/ha'

describe('Hugin activity log', () => {
  it('classifies HA domains into activity categories', () => {
    expect(classifyDomain('automation')).toBe('automation')
    expect(classifyDomain('climate')).toBe('climate')
    expect(classifyDomain('light')).toBe('control')
    expect(classifyDomain('switch')).toBe('control')
    expect(classifyDomain('binary_sensor')).toBe('sensor')
    expect(classifyDomain('zone')).toBe('other')
  })

  it('merges live + historical logbook events, deduplicates within 2s, resolves friendly names and formats text', () => {
    const t0 = Date.UTC(2026, 11, 18, 21, 47, 0) / 1000
    const states: Record<string, HAEntityState> = {
      'climate.demo_heater': {
        entity_id: 'climate.demo_heater',
        state: 'off',
        last_changed: '2026-12-18T21:47:00Z',
        last_updated: '2026-12-18T21:47:00Z',
        attributes: { friendly_name: 'Demo Wall Heater' },
      },
    }
    const history: HALogbookEvent[] = [
      {
        when: t0,
        entity_id: 'climate.demo_heater',
        state: 'off',
        context_name: 'Night Schedule',
      },
      {
        when: t0 - 60,
        entity_id: 'automation.demo_sched',
        name: 'Night Schedule',
        message: 'triggered by time',
      },
    ]
    const live: HALogbookEvent[] = [
      {
        when: t0 + 0.5,
        entity_id: 'climate.demo_heater',
        state: 'off',
      },
    ]

    const entries = normalizeLogbookEvents(history, live, states, 'nb')
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({
      entityId: 'climate.demo_heater',
      name: 'Demo Wall Heater',
      summary: '→ off',
      category: 'climate',
      triggerSource: 'Night Schedule',
    })
    expect(entries[1]).toMatchObject({
      entityId: 'automation.demo_sched',
      name: 'Night Schedule',
      summary: 'triggered by time',
      category: 'automation',
    })

    const txt = formatActivityAsText(entries, 'nb-NO', 'nb')
    expect(txt).toContain('[climate] Demo Wall Heater (climate.demo_heater): → off')
    expect(txt).toContain('[automation] Night Schedule (automation.demo_sched): triggered by time')
  })

  it('provides anonymous demo logbook entries', () => {
    const demo = createDemoLogbookEvents(Date.UTC(2026, 11, 18, 22, 0, 0))
    expect(demo.length).toBeGreaterThan(0)
    expect(demo.every(e => !e.entity_id || e.entity_id.includes('.demo_'))).toBe(true)
  })
})
