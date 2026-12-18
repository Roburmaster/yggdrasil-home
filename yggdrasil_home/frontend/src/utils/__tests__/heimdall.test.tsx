import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { EMPTY_ENTITY_BINDINGS } from '../../config/haEntities'
import Heimdall from '../../components/Heimdall'
import { diagnose, graphReferences, higherSeverity, reference, traceFailures, type References } from '../heimdall'


vi.mock('../../services/serverSync', () => ({ shared: {} }))

const now = Date.UTC(2026, 0, 2)
function sensor(state: string, device_class = 'battery', unit = '%', age = 0, id = 'sensor.demo_test') {
  const iso = new Date(now - age * 3600000).toISOString()
  return { [id]: {
    entity_id: id, state, last_updated: iso, last_changed: iso,
    attributes: { device_class, unit_of_measurement: unit },
  } }
}
function checks(...args: Parameters<typeof sensor>) {
  return diagnose(sensor(...args), new Map(), now).map(row => row.kind)
}

describe('Heimdall', () => {
  it('keeps explicit empty choices and dynamic targets out of missing references', () => {
    const refs: References = new Map()
    reference(refs, '', 'settings')
    reference(refs, ' sensor.demo_removed ', 'settings')
    reference(refs, 'sensor.demo_removed', 'card')
    graphReferences(refs, {
      schemaVersion: 1, id: 'test', enabled: true, variables: [],
      automation: { alias: 'test', mode: 'single' },
      name: 'test', nodes: [
        { id: 'n1', type: 'action.call_service', position: { x: 0, y: 0 }, config: { entity_id: 'sensor.demo_wired_out' } },
        { id: 'n2', type: 'data.get_state', position: { x: 0, y: 0 }, config: { entity_id: 'sensor.demo_static_get' } },
        { id: 'n3', type: 'trigger.virtual_button', position: { x: 0, y: 0 }, config: { mode: 'event', entity_id: 'input_button.demo_unused' } },
        { id: 'n4', type: 'trigger.virtual_button', position: { x: 0, y: 0 }, config: { mode: 'input_button', entity_id: 'input_button.demo_used' } },
        { id: 'n5', type: 'flow.wait_for_trigger', position: { x: 0, y: 0 }, config: { waitKind: 'template', entity_id: 'sensor.demo_template_skip' } },
        { id: 'n6', type: 'data.constant', position: { x: 0, y: 0 }, config: { valueType: 'entity', value: 'light.demo_const' } },
      ],
      edges: [{ id: 'edge', source: 'input', sourceHandle: 'entity_id', pinType: 'entity', target: 'n1', targetHandle: 'entity_in' }],
    })
    const missing = diagnose({}, refs, now)
    expect(missing.map(r => r.id)).toEqual([
      'sensor.demo_removed',
      'sensor.demo_static_get',
      'input_button.demo_used',
      'light.demo_const',
    ])
    expect(missing[0]).toMatchObject({ kind: 'missing', sources: ['settings', 'card'] })
  })
  it('distinguishes absent values from low readings and trims unitless LQI', () => {
    expect(checks('unknown')).toEqual(['unknown'])
    expect(checks('unavailable')).toEqual(['offline'])
    expect(checks('0')).toEqual(['battery'])
    expect(checks('20')).toEqual(['battery'])
    expect(checks('21')).toEqual([])
    expect(checks('3', 'battery', 'V')).toEqual([])
    expect(checks('49', '', 'LQI')).toEqual(['signal'])
    expect(checks('50', '', 'LQI')).toEqual([])
    const unitlessLqi = diagnose(sensor('42', '', '', 0, 'sensor.demo_lqi'), new Map(), now)
    expect(unitlessLqi).toMatchObject([{ kind: 'signal', detail: '42' }])
  })
  it('checks physical bounds and only flags unchanged readings on selected classes', () => {
    expect(checks('101', 'humidity')).toEqual(['range'])
    expect(checks('-274', 'temperature', '°C')).toEqual(['range'])
    expect(checks('-50', 'power', 'W', 23)).toEqual([])
    expect(checks('0', 'power', 'W', 24)).toEqual(['unchanged'])
    expect(checks('80', 'battery', '%', 72)).toEqual([])
  })
  it('scopes onlyReferenced diagnostics and preserves highest severity', () => {
    const states = {
      ...sensor('10', 'battery', '%', 0, 'sensor.demo_unref_battery'),
      ...sensor('unavailable', 'power', 'W', 0, 'sensor.demo_floor_node'),
    }
    const refs: References = new Map()
    reference(refs, 'sensor.demo_floor_node', 'Floor 1')
    expect(diagnose(states, refs, now, true).map(r => r.id)).toEqual(['sensor.demo_floor_node'])
    expect(higherSeverity('unchanged', 'offline')).toBe('offline')
    expect(higherSeverity('missing', 'battery')).toBe('missing')
  })
  it('only includes the latest failure, resolves friendly name and omits raw error text', () => {
    const t = { item_id: 'demo_id_1', run_id: '1', timestamp: { start: '2026-01-01T00:00Z' }, state: 'stopped', error: 'private' }
    const states = {
      'automation.demo_night_mode': {
        entity_id: 'automation.demo_night_mode',
        state: 'on',
        last_updated: '2026-01-01T00:00Z',
        last_changed: '2026-01-01T00:00Z',
        attributes: { id: 'demo_id_1', friendly_name: 'Demo Night Mode' },
      },
    }
    expect(traceFailures([{ ...t, timestamp: { start: '2026-01-02T00:00Z' }, error: undefined }, t], states)).toEqual([])
    const failures = traceFailures([t], states)
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({ id: 'automation.demo_night_mode', name: 'Demo Night Mode', kind: 'automation' })
    expect(JSON.stringify(failures)).not.toContain('private')
  })
  it('renders the findings and hides live checks in demo mode', () => {
    const html = renderToStaticMarkup(<LanguageProvider><Heimdall states={sensor('12')} views={[]}
      bindings={EMPTY_ENTITY_BINDINGS} minute={now / 60000} demo traces={async () => []} openHouse={() => {}} /></LanguageProvider>)
    expect(html).toContain('12 %')
    expect(html).toContain('sensor.demo_test')
    expect(html).not.toContain('HA-spor</button>')
  })
})
