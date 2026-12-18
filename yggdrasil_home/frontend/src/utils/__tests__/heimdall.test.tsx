import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { EMPTY_ENTITY_BINDINGS } from '../../config/haEntities'
import Heimdall from '../../components/Heimdall'
import { diagnose, graphReferences, reference, traceFailures, type References } from '../heimdall'


vi.mock('../../services/serverSync', () => ({ shared: {} }))

const now = Date.UTC(2026, 0, 2)
function sensor(state: string, device_class = 'battery', unit = '%', age = 0) {
  const iso = new Date(now - age * 3600000).toISOString()
  return { 'sensor.demo_test': {
    entity_id: 'sensor.demo_test', state, last_updated: iso, last_changed: iso,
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
    reference(refs, 'sensor.demo_removed', 'settings')
    reference(refs, 'sensor.demo_removed', 'card')
    graphReferences(refs, {
      schemaVersion: 1, id: 'test', enabled: true, variables: [],
      automation: { alias: 'test', mode: 'single' },
      name: 'test', nodes: [{ id: 'n', type: 'action.service', position: { x: 0, y: 0 }, config: { entity_id: 'sensor.demo_unused' } }],
      edges: [{ id: 'edge', source: 'input', sourceHandle: 'out', pinType: 'entity', target: 'n', targetHandle: 'entity_id' }],
    })
    expect(diagnose({}, refs, now)).toMatchObject([{ kind: 'missing', sources: ['settings', 'card'] }])
  })
  it('distinguishes absent values from low readings', () => {
    expect(checks('unknown')).toEqual(['unknown'])
    expect(checks('unavailable')).toEqual(['offline'])
    expect(checks('0')).toEqual(['battery'])
    expect(checks('20')).toEqual(['battery'])
    expect(checks('21')).toEqual([])
    expect(checks('3', 'battery', 'V')).toEqual([])
    expect(checks('49', '', 'LQI')).toEqual(['signal'])
    expect(checks('50', '', 'LQI')).toEqual([])
  })
  it('checks physical bounds and only flags unchanged readings on selected classes', () => {
    expect(checks('101', 'humidity')).toEqual(['range'])
    expect(checks('-274', 'temperature', '°C')).toEqual(['range'])
    expect(checks('-50', 'power', 'W', 23)).toEqual([])
    expect(checks('0', 'power', 'W', 24)).toEqual(['unchanged'])
    expect(checks('80', 'battery', '%', 72)).toEqual([])
  })
  it('only includes the latest failure without raw error text', () => {
    const t = { item_id: 'demo', run_id: '1', timestamp: { start: '2026-01-01T00:00Z' }, state: 'stopped', error: 'private' }
    expect(traceFailures([{ ...t, timestamp: { start: '2026-01-02T00:00Z' }, error: undefined }, t])).toEqual([])
    expect(traceFailures([t])).toHaveLength(1)
    expect(JSON.stringify(traceFailures([t]))).not.toContain('private')
  })
  it('renders the findings and hides live checks in demo mode', () => {
    const html = renderToStaticMarkup(<LanguageProvider><Heimdall states={sensor('12')} views={[]}
      bindings={EMPTY_ENTITY_BINDINGS} minute={now / 60000} demo traces={async () => []} openHouse={() => {}} /></LanguageProvider>)
    expect(html).toContain('12 %')
    expect(html).toContain('sensor.demo_test')
    expect(html).not.toContain('HA-spor</button>')
  })
})
