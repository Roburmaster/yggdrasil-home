import type { HAEntityState, HAAutomationTraceSummary } from '../types/ha'
import type { VanaheimGraph } from '../vanaheim/types/graph'

export const categories = ['missing', 'offline', 'unknown', 'battery', 'signal', 'range', 'unchanged', 'automation'] as const
export type Category = typeof categories[number]
export interface Finding {
  id: string
  name: string
  kind: Category
  detail: string
  sources: string[]
}
export type References = Map<string, Set<string>>

export function reference(refs: References, id: unknown, source: string) {
  if (typeof id !== 'string') return
  const clean = id.trim()
  if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(clean)) return
  if (!refs.has(clean)) refs.set(clean, new Set())
  refs.get(clean)!.add(source)
}

export function higherSeverity(a: Category | undefined, b: Category | undefined): Category | undefined {
  if (!a) return b
  if (!b) return a
  return categories.indexOf(a) <= categories.indexOf(b) ? a : b
}

export function graphReferences(refs: References, graph: VanaheimGraph) {
  const source = 'Blueprints · ' + graph.name
  for (const group of [graph, ...(graph.macros ?? [])]) {
    for (const node of group.nodes) {
      if (node.disabled || node.yamlOverride?.enabled) continue
      if (node.type === 'data.constant') {
        if (node.config.valueType === 'entity') reference(refs, node.config.value, source)
        continue
      }
      if (node.type === 'trigger.virtual_button' && node.config.mode !== 'input_button') continue
      if (node.type === 'flow.wait_for_trigger' && node.config.waitKind === 'template') continue
      const wiredEntity = group.edges.some(
        edge => edge.target === node.id && (edge.targetHandle === 'entity_in' || edge.targetHandle === 'entity_id')
      )
      if (!wiredEntity) {
        reference(refs, node.config.entity_id, source)
      }
    }
  }
}

export function diagnose(
  states: Record<string, HAEntityState>,
  refs: References,
  now: number,
  onlyReferenced = false
) {
  const rows: Finding[] = []
  const ids = onlyReferenced ? refs.keys() : new Set([...refs.keys(), ...Object.keys(states)])
  for (const id of ids) {
    const entity = states[id]
    const a = entity?.attributes ?? {}
    const name = String(a.friendly_name ?? id)
    const add = (kind: Category, detail = '') =>
      rows.push({ id, name, kind, detail, sources: [...(refs.get(id) ?? [])] })
    if (!entity) { add('missing'); continue }
    const value = String(entity.state ?? '')
    if (value === 'unavailable') { add('offline'); continue }
    if (value === 'unknown') { add('unknown'); continue }
    const cls = a.device_class
    if (id.startsWith('binary_sensor.') && cls === 'battery' && value === 'on') add('battery')
    if (!id.startsWith('sensor.')) continue
    const unit = String(a.unit_of_measurement ?? '')
    const n = Number(value)
    const battery = cls === 'battery' && unit === '%'
    const percent = battery || (cls === 'humidity' && unit === '%')
    const lqi = /_(linkquality|link_quality|lqi)$/.test(id) || unit.toLowerCase() === 'lqi'
    const temp = cls === 'temperature' && ['°C', '°F', 'K'].includes(unit)
    if (!percent && !lqi && !temp && cls !== 'power') continue
    const reading = Number.isFinite(n) ? (unit ? n + ' ' + unit : String(n)) : ''
    if (!value.trim() || !Number.isFinite(n) || (percent && (n < 0 || n > 100)) ||
        (lqi && (n < 0 || n > 255)) ||
        (temp && n < (unit === 'K' ? 0 : unit === '°F' ? -459.67 : -273.15))) {
      add('range', reading)
      continue
    }
    if (battery && n <= 20) add('battery', reading)
    if (lqi && n < 50) add('signal', reading)
    // last_updated measures change, not a confirmed radio heartbeat.
    const hours = Math.floor((now - Date.parse(entity.last_updated)) / 3600000)
    if ((temp || cls === 'power' || cls === 'humidity') && hours >= 24) add('unchanged', hours + ' h')
  }
  return rows
}

export function traceFailures(
  traces: HAAutomationTraceSummary[],
  states?: Record<string, HAEntityState>
): Finding[] {
  const automationNames = new Map<string, { name: string; entityId: string }>()
  if (states) {
    for (const [entityId, entity] of Object.entries(states)) {
      if (!entityId.startsWith('automation.')) continue
      const autoId = entity.attributes?.id
      if (typeof autoId === 'string' && autoId) {
        automationNames.set(autoId, {
          name: String(entity.attributes?.friendly_name ?? entityId),
          entityId,
        })
      }
    }
  }
  const latest = new Map<string, HAAutomationTraceSummary>()
  for (const trace of traces) {
    const previous = latest.get(trace.item_id)
    const currStart = Date.parse(trace.timestamp?.start ?? '')
    const prevStart = Date.parse(previous?.timestamp?.start ?? '')
    if (!previous || (Number.isFinite(currStart) && (!Number.isFinite(prevStart) || currStart > prevStart))) {
      latest.set(trace.item_id, trace)
    }
  }
  return [...latest.values()]
    .filter(t => t.error || t.script_execution === 'error' || t.state === 'error')
    .map(t => {
      const matched = automationNames.get(t.item_id)
      return {
        id: matched?.entityId ?? t.item_id,
        name: matched?.name ?? t.item_id,
        kind: 'automation',
        detail: t.timestamp?.start ?? '',
        sources: [],
      }
    })
}
