import { describe, expect, it } from 'vitest'
import {
  classifyDomain,
  createDemoLogbookEvents,
  createDemoTraces,
  formatActivityAsText,
  formatTraceDetailAsLines,
  normalizeAutomationTraces,
  normalizeLogbookEvents,
} from '../activityLog'
import type { HAAutomationTraceDetail, HAAutomationTraceSummary, HAEntityState, HALogbookEvent } from '../../types/ha'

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
      {
        when: t0 - 60 + 0.4,
        domain: 'automation',
        entity_id: 'automation.demo_sched',
        name: 'Night Schedule',
        message: 'triggered',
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

  it('provides anonymous demo logbook entries and demo traces', () => {
    const now = Date.UTC(2026, 11, 18, 22, 0, 0)
    const demo = createDemoLogbookEvents(now)
    expect(demo.length).toBeGreaterThan(0)
    expect(demo.every(e => !e.entity_id || e.entity_id.includes('.demo_'))).toBe(true)
    const demoTraces = createDemoTraces(now)
    expect(demoTraces).toHaveLength(1)
    expect(demoTraces[0].item_id).toContain('demo_')
  })

  it('normalizes HA automation traces with severity, friendly names, warnings and step-by-step text', () => {
    const states: Record<string, HAEntityState> = {
      'automation.demo_sched': {
        entity_id: 'automation.demo_sched',
        state: 'on',
        last_changed: '2026-12-18T22:00:00Z',
        last_updated: '2026-12-18T22:00:00Z',
        attributes: { id: 'vanaheim_demo_sched', friendly_name: 'Demo Schedule' },
      },
    }
    const traces: HAAutomationTraceSummary[] = [
      {
        item_id: 'vanaheim_demo_sched',
        run_id: 'r1',
        state: 'stopped',
        script_execution: 'finished',
        timestamp: { start: '2026-12-18T22:10:00.000Z', finish: '2026-12-18T22:10:00.250Z' },
        trigger: 'time',
        last_step: 'action/0/choose/0/sequence/0',
      },
      {
        item_id: 'vanaheim_demo_sched',
        run_id: 'r2',
        state: 'stopped',
        script_execution: 'error',
        timestamp: { start: '2026-12-18T22:11:00.000Z' },
        trigger: 'time',
        last_step: 'action/0/choose/1/sequence/0',
        error: 'Service not found',
      },
      {
        item_id: 'vanaheim_demo_sched',
        run_id: 'r3',
        state: 'stopped',
        script_execution: 'finished',
        timestamp: { start: '2026-12-18T22:12:00.000Z' },
        last_step: 'action/0',
      },
    ]

    const entries = normalizeAutomationTraces(traces, states, 'nb')
    expect(entries).toHaveLength(3)
    // Sorted newest first: r3, r2, r1
    expect(entries[0]).toMatchObject({ name: 'Demo Schedule', severity: 'warn' })
    expect(entries[0].summary).toContain('trigger-ID')
    expect(entries[1]).toMatchObject({ name: 'Demo Schedule', severity: 'error' })
    expect(entries[1].summary).toContain('Service not found')
    expect(entries[2]).toMatchObject({ name: 'Demo Schedule', severity: 'ok' })
    expect(entries[2].detail).toContain('action/0/choose/0/sequence/0')

    const detail: HAAutomationTraceDetail = {
      ...traces[0],
      trace: {
        'trigger/0': [
          {
            path: 'trigger/0',
            timestamp: '2026-12-18T22:10:00.000Z',
            changed_variables: { trigger: { platform: 'time', id: 'trg_start' } },
          },
        ],
        'action/0/choose/0/sequence/0': [
          {
            path: 'action/0/choose/0/sequence/0',
            timestamp: '2026-12-18T22:10:00.120Z',
            result: { ok: true },
          },
        ],
      },
    }
    const lines = formatTraceDetailAsLines(detail, 'nb-NO')
    expect(lines[0]).toContain('item_id: vanaheim_demo_sched')
    expect(lines.some(l => l.includes('trigger{platform=time, id=trg_start}'))).toBe(true)
    expect(lines.some(l => l.includes('action/0/choose/0/sequence/0'))).toBe(true)
  })
})
