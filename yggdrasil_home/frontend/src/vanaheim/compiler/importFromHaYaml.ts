import { parse, stringify } from 'yaml'
import { createNodeInstance } from '../nodes/registry'
import type {
  AutomationMode,
  PinType,
  VanaheimEdge,
  VanaheimGraph,
  VanaheimNode,
  VanaheimVariable,
} from '../types/graph'

export interface ImportYamlResult {
  ok: true
  graph: VanaheimGraph
  warnings: string[]
}

export interface ImportYamlError {
  ok: false
  error: string
}

const VALID_MODES = new Set<AutomationMode>(['single', 'restart', 'queued', 'parallel'])

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function toArray<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[]
  if (v !== undefined && v !== null) return [v as T]
  return []
}

function slugifyId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return base || `imported_${Date.now().toString(36)}`
}

function formatDuration(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const secs = Math.max(0, Math.round(raw))
    const h = String(Math.floor(secs / 3600)).padStart(2, '0')
    const m = String(Math.floor((secs % 3600) / 60)).padStart(2, '0')
    const s = String(secs % 60).padStart(2, '0')
    return `${h}:${m}:${s}`
  }
  if (isRecord(raw)) {
    const h = String(Number(raw.hours ?? 0)).padStart(2, '0')
    const m = String(Number(raw.minutes ?? 0)).padStart(2, '0')
    const s = String(Number(raw.seconds ?? 0)).padStart(2, '0')
    return `${h}:${m}:${s}`
  }
  return '00:00:10'
}

/**
 * One-way importer from Home Assistant automation YAML into a Vanaheim visual graph.
 * Preserves unsupported steps as `raw.yaml` fallback nodes so no logic is ever lost.
 */
export function importHaYamlToVanaheimGraph(
  yamlText: string,
  options?: { idOverride?: string }
): ImportYamlResult | ImportYamlError {
  const trimmed = yamlText.trim()
  if (!trimmed) return { ok: false, error: 'YAML input is empty.' }

  let parsed: unknown
  try {
    parsed = parse(trimmed)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid YAML syntax.' }
  }

  let doc: Record<string, unknown> | null = null
  const warnings: string[] = []
  if (Array.isArray(parsed)) {
    const first = parsed.find(isRecord)
    if (!first) return { ok: false, error: 'YAML list does not contain an automation object.' }
    doc = first
    if (parsed.length > 1) {
      warnings.push(`YAML contained ${parsed.length} automations; imported the first one.`)
    }
  } else if (isRecord(parsed)) {
    doc = parsed
  } else {
    return { ok: false, error: 'Expected a Home Assistant automation mapping or list.' }
  }

  const rawTriggers = toArray<Record<string, unknown>>(doc.triggers ?? doc.trigger)
  const rawConditions = toArray<Record<string, unknown>>(doc.conditions ?? doc.condition)
  const rawActions = toArray<Record<string, unknown>>(doc.actions ?? doc.action)

  const alias = typeof doc.alias === 'string' && doc.alias.trim() ? doc.alias.trim() : 'Imported Automation'
  const description = typeof doc.description === 'string' ? doc.description.trim() : ''
  const mode = typeof doc.mode === 'string' && VALID_MODES.has(doc.mode as AutomationMode)
    ? (doc.mode as AutomationMode)
    : 'single'
  const max = typeof doc.max === 'number' && Number.isInteger(doc.max) && doc.max >= 1 ? doc.max : undefined

  const variables: VanaheimVariable[] = []
  if (isRecord(doc.variables)) {
    for (const [varName, val] of Object.entries(doc.variables)) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(varName)) continue
      const vType =
        typeof val === 'boolean'
          ? 'boolean'
          : typeof val === 'number'
            ? 'number'
            : typeof val === 'object' && val !== null
              ? 'object'
              : 'string'
      variables.push({
        name: varName,
        type: vType,
        initialValue: vType === 'object' ? JSON.stringify(val) : String(val ?? ''),
      })
    }
  }

  const nodes: VanaheimNode[] = []
  const edges: VanaheimEdge[] = []
  let edgeSeq = 1
  const addEdge = (source: string, sourceHandle: string, target: string, targetHandle: string, pinType: PinType = 'exec') => {
    edges.push({
      id: `imp_e_${edgeSeq++}`,
      source,
      sourceHandle,
      target,
      targetHandle,
      pinType,
    })
  }

  const pushNode = (type: VanaheimNode['type'], x: number, y: number, config: Record<string, unknown>, label?: string) => {
    const node = createNodeInstance(type, { x, y })
    node.config = { ...node.config, ...config }
    if (label) node.label = label
    nodes.push(node)
    return node
  }

  // 1. Convert Triggers
  const triggerNodes: VanaheimNode[] = []
  rawTriggers.forEach((trg, idx) => {
    const y = 80 + idx * 170
    const platform = String(trg.trigger ?? trg.platform ?? '').trim()
    if (platform === 'time') {
      triggerNodes.push(
        pushNode('trigger.time', 80, y, {
          at: typeof trg.at === 'string' ? trg.at : '07:00:00',
        })
      )
    } else if (platform === 'state') {
      const entity = Array.isArray(trg.entity_id) ? String(trg.entity_id[0] ?? '') : String(trg.entity_id ?? '')
      triggerNodes.push(
        pushNode('trigger.state', 80, y, {
          entity_id: entity,
          from: trg.from !== undefined ? String(trg.from) : '',
          to: trg.to !== undefined ? String(trg.to) : '',
          for: trg.for ? formatDuration(trg.for) : '',
        })
      )
    } else if (platform === 'numeric_state') {
      const entity = Array.isArray(trg.entity_id) ? String(trg.entity_id[0] ?? '') : String(trg.entity_id ?? '')
      triggerNodes.push(
        pushNode('trigger.numeric_state', 80, y, {
          entity_id: entity,
          above: trg.above !== undefined ? String(trg.above) : '',
          below: trg.below !== undefined ? String(trg.below) : '',
          for: trg.for ? formatDuration(trg.for) : '',
        })
      )
    } else if (platform === 'sun') {
      triggerNodes.push(
        pushNode('trigger.sun', 80, y, {
          event: trg.event === 'sunrise' ? 'sunrise' : 'sunset',
          offset: typeof trg.offset === 'string' ? trg.offset : '00:00:00',
        })
      )
    } else if (platform === 'event') {
      const evType = String(trg.event_type ?? '')
      const evData = isRecord(trg.event_data) ? trg.event_data : {}
      if (evType === 'vanaheim_button_press' && typeof evData.button_id === 'string') {
        triggerNodes.push(
          pushNode('trigger.virtual_button', 80, y, {
            mode: 'event',
            buttonId: evData.button_id,
            buttonName: evData.button_id,
          })
        )
      } else {
        triggerNodes.push(
          pushNode('trigger.event', 80, y, {
            event_type: evType || 'custom_event',
            event_data_json: Object.keys(evData).length > 0 ? JSON.stringify(evData, null, 2) : '{}',
          })
        )
      }
    } else {
      warnings.push(`Trigger #${idx + 1} (${platform || 'unknown'}) kept as custom YAML override.`)
      const n = pushNode('trigger.event', 80, y, { event_type: platform || 'custom' }, `Trigger: ${platform || 'YAML'}`)
      n.yamlOverride = { enabled: true, raw: stringify(trg).trim() }
      triggerNodes.push(n)
    }
  })

  // Helper to build a linear chain of actions starting at (startX, startY)
  function buildActionChain(
    steps: Record<string, unknown>[],
    startX: number,
    startY: number
  ): { first: VanaheimNode | null; last: VanaheimNode | null; nextX: number } {
    let first: VanaheimNode | null = null
    let prev: VanaheimNode | null = null
    let x = startX
    let y = startY

    for (const step of steps) {
      let node: VanaheimNode
      if (typeof step.action === 'string' || typeof step.service === 'string') {
        const actionName = String(step.action ?? step.service)
        const target = isRecord(step.target) ? step.target : {}
        const rawEntity = target.entity_id ?? step.entity_id
        const entityId = Array.isArray(rawEntity) ? String(rawEntity[0] ?? '') : String(rawEntity ?? '')
        const dataObj = isRecord(step.data) ? step.data : {}
        node = pushNode('action.call_service', x, y, {
          action: actionName,
          entity_id: entityId,
          dataJson: JSON.stringify(dataObj, null, 2),
          continueOnError: step.continue_on_error === true,
          responseVariable: typeof step.response_variable === 'string' ? step.response_variable : '',
        })
      } else if (step.delay !== undefined) {
        node = pushNode('action.delay', x, y, {
          duration: formatDuration(step.delay),
        })
      } else if (typeof step.stop === 'string') {
        node = pushNode('action.stop', x, y, {
          reason: step.stop,
          isError: step.error === true,
        })
      } else if (step.wait_for_trigger !== undefined) {
        const wTriggers = toArray<Record<string, unknown>>(step.wait_for_trigger)
        const firstTrg = wTriggers[0]
        if (wTriggers.length === 1 && firstTrg && (firstTrg.trigger === 'time' || firstTrg.platform === 'time') && typeof firstTrg.at === 'string') {
          node = pushNode('flow.wait_until_time', x, y, {
            at: firstTrg.at,
          })
        } else {
          node = pushNode('flow.wait_for_trigger', x, y, {
            waitKind: 'trigger',
            triggerYaml: stringify(wTriggers).trim(),
            timeout: step.timeout ? formatDuration(step.timeout) : '',
            continueOnTimeout: step.continue_on_timeout !== false,
          })
        }
      } else if (step.if !== undefined && step.then !== undefined) {
        const condList = toArray<Record<string, unknown>>(step.if)
        node = pushNode('flow.branch', x, y, {})
        // If single time condition, attach a data.time_condition node!
        if (condList.length === 1 && condList[0]?.condition === 'time') {
          const tc = pushNode('data.time_condition', x - 20, y + 180, {
            after: typeof condList[0].after === 'string' ? condList[0].after : '',
            before: typeof condList[0].before === 'string' ? condList[0].before : '',
            weekdays: Array.isArray(condList[0].weekday) ? condList[0].weekday : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
          })
          addEdge(tc.id, 'result', node.id, 'condition', 'boolean')
        } else {
          warnings.push('Imported if-condition preserved on Branch node YAML override.')
          node.yamlOverride = { enabled: true, raw: stringify(step).trim() }
        }
        const thenChain = buildActionChain(toArray<Record<string, unknown>>(step.then), x + 320, y - 60)
        if (thenChain.first) addEdge(node.id, 'true_out', thenChain.first.id, 'exec_in')
        const elseChain = buildActionChain(toArray<Record<string, unknown>>(step.else), x + 320, y + 150)
        if (elseChain.first) addEdge(node.id, 'false_out', elseChain.first.id, 'exec_in')
        x = Math.max(thenChain.nextX, elseChain.nextX)
      } else if (isRecord(step.variables)) {
        const entries = Object.entries(step.variables)
        if (entries.length === 1) {
          const [varName, val] = entries[0]
          node = pushNode('var.set', x, y, {
            varName,
            fallbackValue: typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? ''),
          })
        } else {
          node = pushNode('raw.yaml', x, y, { raw: stringify(step).trim() }, 'Variables (YAML)')
        }
      } else {
        warnings.push('Preserved advanced action block as Raw YAML node.')
        node = pushNode('raw.yaml', x, y, { raw: stringify(step).trim() }, 'Raw Action (YAML)')
      }

      if (!first) first = node
      if (prev) {
        const outHandle = prev.type === 'flow.wait_for_trigger' ? 'triggered_out' : 'exec_out'
        addEdge(prev.id, outHandle, node.id, 'exec_in')
      }
      prev = node
      x += 320
    }

    return { first, last: prev, nextX: x }
  }

  let actionStartX = 420
  let entryNode: VanaheimNode | null = null

  // If top-level HA conditions exist, wrap actions behind a Branch or note them
  if (rawConditions.length > 0) {
    if (rawConditions.length === 1 && rawConditions[0]?.condition === 'time') {
      const tc = pushNode('data.time_condition', 360, 260, {
        after: typeof rawConditions[0].after === 'string' ? rawConditions[0].after : '',
        before: typeof rawConditions[0].before === 'string' ? rawConditions[0].before : '',
        weekdays: Array.isArray(rawConditions[0].weekday) ? rawConditions[0].weekday : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      })
      const br = pushNode('flow.branch', 420, 80, {}, 'Top-level Condition')
      addEdge(tc.id, 'result', br.id, 'condition', 'boolean')
      entryNode = br
      actionStartX = 760
      const chain = buildActionChain(rawActions, actionStartX, 80)
      if (chain.first) addEdge(br.id, 'true_out', chain.first.id, 'exec_in')
    } else {
      warnings.push('Top-level HA conditions were converted to a Raw YAML guard block.')
      const rawCond = pushNode('raw.yaml', 420, 80, { raw: stringify({ if: rawConditions, then: rawActions }).trim() }, 'Conditions + Actions (YAML)')
      entryNode = rawCond
    }
  } else {
    const chain = buildActionChain(rawActions, actionStartX, 80)
    entryNode = chain.first
  }

  // Connect triggers to entryNode
  if (entryNode) {
    for (const trgNode of triggerNodes) {
      addEdge(trgNode.id, 'exec_out', entryNode.id, 'exec_in')
    }
  }

  const id = options?.idOverride ?? slugifyId(alias)
  const nowIso = new Date().toISOString()

  return {
    ok: true,
    warnings,
    graph: {
      schemaVersion: 1,
      id,
      name: alias,
      description,
      enabled: true,
      automation: {
        alias,
        description,
        mode,
        ...(max ? { max } : {}),
      },
      variables,
      macros: [],
      nodes,
      edges,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  }
}
