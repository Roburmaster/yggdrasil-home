import { describe, expect, it } from 'vitest'
import {
  acknowledgeAll,
  applyPermitEvent,
  buildGraph,
  dismissOne,
  firstRunStored,
  FIRST_RUN_WINDOW_S,
  integrationOf,
  layoutGraph,
  linkLqi,
  lqiTone,
  newDevices,
  parseStored,
  summarize,
} from '../model'
import type { RatatoskDevice, ZhaDevice } from '../types'

const ieee = (n: number) => '00:00:00:00:00:00:00:0' + n

describe('inbox', () => {
  const devices: RatatoskDevice[] = [
    { id: 'old', name: 'Old', created_at: 100, identifiers: [['zha', ieee(1)]] },
    { id: 'new1', name: 'New 1', created_at: 300, identifiers: [['mqtt', 'x']] },
    { id: 'new2', name: 'New 2', created_at: 400 },
    { id: 'child', name: 'Child', created_at: 500, parent_device_id: 'new2' },
    { id: 'disabled', name: 'Off', created_at: 500, disabled_by: 'user' },
  ]

  it('lists devices added after the acknowledgement, newest first, without children or disabled ones', () => {
    expect(newDevices(devices, { acknowledgedAt: 200, dismissed: [] }).map(d => d.id)).toEqual(['new2', 'new1'])
  })

  it('dismisses single devices and acknowledges with HA time, not the browser clock', () => {
    const stored = dismissOne({ acknowledgedAt: 200, dismissed: [] }, 'new1')
    expect(newDevices(devices, stored).map(d => d.id)).toEqual(['new2'])
    expect(dismissOne(stored, 'new1')).toBe(stored)
    expect(acknowledgeAll(devices, 99999)).toEqual({ acknowledgedAt: 500, dismissed: [] })
    expect(acknowledgeAll([], 42)).toEqual({ acknowledgedAt: 42, dismissed: [] })
  })

  it('validates stored state and starts with a one-week window', () => {
    expect(parseStored(null)).toBeNull()
    expect(parseStored({ acknowledgedAt: 'x' })).toBeNull()
    expect(parseStored({ acknowledgedAt: -1 })).toBeNull()
    expect(parseStored({ acknowledgedAt: 5, dismissed: ['a', 3] })).toEqual({ acknowledgedAt: 5, dismissed: ['a'] })
    expect(firstRunStored(FIRST_RUN_WINDOW_S + 10)).toEqual({ acknowledgedAt: 10, dismissed: [] })
  })

  it('reads the integration from the first identifier', () => {
    expect(integrationOf(devices[0])).toBe('zha')
    expect(integrationOf(devices[2])).toBe('')
  })
})

describe('network graph', () => {
  const zha: ZhaDevice[] = [
    { ieee: ieee(1), name: 'Coordinator', device_type: 'Coordinator', lqi: 255,
      neighbors: [{ ieee: ieee(2), lqi: '200', relationship: 'Child' }, { ieee: ieee(9), lqi: '10', relationship: 'Child' }] },
    { ieee: ieee(2).toUpperCase(), name: 'Plug', device_type: 'Router', lqi: '180', rssi: '-60',
      neighbors: [{ ieee: ieee(1), lqi: 150, relationship: 'Parent' }, { ieee: ieee(3), lqi: 40, relationship: 'Child' },
        { ieee: ieee(4), lqi: 99, relationship: 'PreviousChild' }] },
    { ieee: ieee(3), name: 'Sensor', device_type: 'EndDevice', lqi: 40, available: false, neighbors: [] },
    { ieee: ieee(4), user_given_name: 'Lonely', device_type: 'EndDevice', lqi: null },
  ]
  const graph = buildGraph(zha)

  it('merges both directions into one link and skips unknown or stale neighbours', () => {
    expect(graph.links).toHaveLength(2)
    const main = graph.links.find(l => l.id === ieee(1) + '|' + ieee(2))!
    expect(main).toMatchObject({ lqiForward: 200, lqiBack: 150, kind: 'tree' })
    expect(linkLqi(main)).toBe(150)
  })

  it('maps roles, availability, numbers and isolation', () => {
    const byId = new Map(graph.nodes.map(n => [n.id, n]))
    expect(graph.nodes[0].role).toBe('coordinator')
    expect(byId.get(ieee(2))).toMatchObject({ role: 'router', lqi: 180, rssi: -60, isolated: false })
    expect(byId.get(ieee(3))).toMatchObject({ role: 'end', available: false })
    expect(byId.get(ieee(4))).toMatchObject({ name: 'Lonely', lqi: null, isolated: true })
    expect(summarize(graph)).toEqual({ total: 4, routers: 1, ends: 2, offline: 1, weakLinks: 1, isolated: 1 })
  })

  it('colours LQI in three bands', () => {
    expect([lqiTone(255), lqiTone(170), lqiTone(169), lqiTone(100), lqiTone(99), lqiTone(null)])
      .toEqual(['good', 'good', 'fair', 'fair', 'weak', 'unknown'])
  })

  it('lays out deterministically with the coordinator in the centre and everything in bounds', () => {
    const a = layoutGraph(graph, 1000, 700, 120)
    const b = layoutGraph(graph, 1000, 700, 120)
    expect([...a]).toEqual([...b])
    expect(a.get(ieee(1))).toEqual({ x: 500, y: 350 })
    for (const p of a.values()) {
      expect(p.x).toBeGreaterThanOrEqual(30)
      expect(p.x).toBeLessThanOrEqual(970)
      expect(p.y).toBeGreaterThanOrEqual(30)
      expect(p.y).toBeLessThanOrEqual(670)
    }
  })
})

describe('pairing events', () => {
  it('tracks a device from join to ready and ignores log lines', () => {
    let list = applyPermitEvent([], { type: 'log_output' })
    list = applyPermitEvent(list, { type: 'device_joined', device_info: { ieee: ieee(7).toUpperCase() } })
    expect(list).toEqual([{ ieee: ieee(7), name: '', stage: 'joined', deviceId: null }])
    list = applyPermitEvent(list, { type: 'device_fully_initialized',
      device_info: { ieee: ieee(7), manufacturer: 'Acme', model: 'Sensor', device_reg_id: 'abc' } })
    // A late raw-init message must not move the device backwards.
    list = applyPermitEvent(list, { type: 'raw_device_initialized', device_info: { ieee: ieee(7) } })
    expect(list).toEqual([{ ieee: ieee(7), name: 'Acme Sensor', stage: 'ready', deviceId: 'abc' }])
  })
})
