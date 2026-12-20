import { LineCounter, isNode, parseDocument, stringify } from 'yaml'
import {
  arePinTypesCompatible,
  findPin,
  getNodeDefinition,
  normalizeSwitchCases,
  type NodePinContext,
} from '../nodes/registry'
import type {
  CompiledGraphResult,
  DiagnosticItem,
  NodeYamlResult,
  SourceLineRange,
  VanaheimEdge,
  VanaheimGraph,
  VanaheimMacro,
  VanaheimNode,
} from '../types/graph'

type PathSegment = string | number

interface CompileScope {
  nodes: VanaheimNode[]
  edges: VanaheimEdge[]
  nodeMap: Map<string, VanaheimNode>
  incomingByNodePin: Map<string, VanaheimEdge[]>
  outgoingByNodePin: Map<string, VanaheimEdge[]>
  activeMacro?: VanaheimMacro | null
  macroParamBindings?: Map<string, DataExprResult>
}

interface CompileContext {
  graph: VanaheimGraph
  pinCtx: NodePinContext
  scope: CompileScope
  diagnostics: DiagnosticItem[]
  nodeYamlById: Record<string, NodeYamlResult>
  astPathsByNodeId: Map<string, PathSegment[][]>
  macroCallStack: Set<string>
}

const YAML_STRINGIFY_OPTS = {
  indent: 2,
  lineWidth: 100,
  singleQuote: false,
}

const MAX_MACRO_DEPTH = 8
const VALID_VAR_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/

const VALID_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

function normalizeWeekdays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...VALID_WEEKDAYS]
  const set = new Set(VALID_WEEKDAYS)
  const filtered = raw.map((d) => String(d).toLowerCase()).filter((d) => set.has(d as (typeof VALID_WEEKDAYS)[number]))
  return filtered.length > 0 ? filtered : [...VALID_WEEKDAYS]
}

function normalizeTimeString(raw: unknown, fallback = ''): string {
  const s = String(raw ?? '').trim()
  if (!s) return fallback
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`
  return s
}

function buildTimeConditionObject(cfg: Record<string, unknown>): Record<string, unknown> {
  const obj: Record<string, unknown> = { condition: 'time' }
  const after = normalizeTimeString(cfg.after)
  const before = normalizeTimeString(cfg.before)
  if (after) obj.after = after
  if (before) obj.before = before
  const weekdays = normalizeWeekdays(cfg.weekdays)
  if (weekdays.length < 7) obj.weekday = weekdays
  return obj
}

function pinKey(nodeId: string, handleId: string): string {
  return `${nodeId}::${handleId}`
}

function createScope(
  nodes: VanaheimNode[],
  edges: VanaheimEdge[],
  activeMacro?: VanaheimMacro | null,
  macroParamBindings?: Map<string, DataExprResult>
): CompileScope {
  const nodeMap = new Map<string, VanaheimNode>()
  const incomingByNodePin = new Map<string, VanaheimEdge[]>()
  const outgoingByNodePin = new Map<string, VanaheimEdge[]>()
  for (const n of nodes) nodeMap.set(n.id, n)
  for (const e of edges) {
    const inK = pinKey(e.target, e.targetHandle)
    const outK = pinKey(e.source, e.sourceHandle)
    incomingByNodePin.set(inK, [...(incomingByNodePin.get(inK) ?? []), e])
    outgoingByNodePin.set(outK, [...(outgoingByNodePin.get(outK) ?? []), e])
  }
  return { nodes, edges, nodeMap, incomingByNodePin, outgoingByNodePin, activeMacro, macroParamBindings }
}

function recordPath(ctx: CompileContext, nodeId: string, path: PathSegment[]) {
  if (ctx.scope.activeMacro) return
  const list = ctx.astPathsByNodeId.get(nodeId) ?? []
  list.push(path)
  ctx.astPathsByNodeId.set(nodeId, list)
}

function escapeJinjaString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function formatYaml(value: unknown): string {
  return stringify(value, YAML_STRINGIFY_OPTS).trimEnd()
}

export function validateYamlFragment(
  raw: string,
  expectedRoot: 'mapping' | 'mapping_or_list' = 'mapping'
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: 'YAML cannot be empty' }
  }
  const doc = parseDocument(trimmed, { schema: 'core' })
  if (doc.errors.length > 0) {
    return { ok: false, error: doc.errors[0].message }
  }
  const jsVal = doc.toJS()
  if (expectedRoot === 'mapping') {
    if (!isPlainRecord(jsVal)) {
      return { ok: false, error: 'Root YAML node must be a key/value mapping' }
    }
  } else {
    const valid =
      isPlainRecord(jsVal) || (Array.isArray(jsVal) && jsVal.length > 0 && jsVal.every(isPlainRecord))
    if (!valid) {
      return { ok: false, error: 'Root YAML node must be a mapping or a non-empty list of mappings' }
    }
  }
  return { ok: true, value: jsVal }
}

function parseJsonObjectString(raw: unknown): { ok: true; value: Record<string, unknown> } | { ok: false } {
  if (isPlainRecord(raw)) return { ok: true, value: raw }
  const text = String(raw ?? '').trim()
  if (!text || text === '{}') return { ok: true, value: {} }
  try {
    const parsed = JSON.parse(text)
    if (isPlainRecord(parsed)) return { ok: true, value: parsed }
    return { ok: false }
  } catch {
    return { ok: false }
  }
}

function parseJsonArrayString(raw: unknown): { ok: true; value: unknown[] } | { ok: false } {
  if (Array.isArray(raw)) return { ok: true, value: raw }
  const text = String(raw ?? '').trim()
  if (!text) return { ok: true, value: [] }
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return { ok: true, value: parsed }
    return { ok: false }
  } catch {
    return { ok: false }
  }
}

function literalToJinja(value: string, valueType: string): string {
  if (valueType === 'number') {
    const n = Number(value)
    return Number.isFinite(n) ? String(n) : '0'
  }
  if (valueType === 'boolean') {
    return value === 'true' ? 'true' : 'false'
  }
  return escapeJinjaString(value)
}

function literalToYamlValue(value: string, valueType: string): unknown {
  if (valueType === 'number') {
    const n = Number(value)
    return Number.isFinite(n) ? n : 0
  }
  if (valueType === 'boolean') {
    return value === 'true'
  }
  return value
}

function coerceExpressionAsNumber(expr: string): string {
  if (/^-?\d+(\.\d+)?$/.test(expr.trim())) return expr.trim()
  return `(${expr} | float(0))`
}

function sanitizeIdentifier(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_]/g, '_')
}

interface DataExprResult {
  jinja: string
  staticValue?: unknown
  isStatic: boolean
}

function resolveDataInput(
  ctx: CompileContext,
  node: VanaheimNode,
  handleId: string,
  visiting: Set<string>
): DataExprResult | null {
  const incoming = ctx.scope.incomingByNodePin.get(pinKey(node.id, handleId))
  if (!incoming || incoming.length === 0) return null
  const edge = incoming[0]
  const sourceNode = ctx.scope.nodeMap.get(edge.source)
  if (!sourceNode || sourceNode.disabled) return null
  return evaluateDataNode(ctx, sourceNode, edge.sourceHandle, visiting)
}

function evaluateDataNode(
  ctx: CompileContext,
  node: VanaheimNode,
  handleId: string,
  visiting: Set<string>
): DataExprResult {
  if (visiting.has(node.id)) {
    ctx.diagnostics.push({
      severity: 'error',
      code: 'DATA_CYCLE',
      nodeId: node.id,
      messageNb: `Syklisk datakobling oppdaget på node "${node.label || node.id}".`,
      messageEn: `Cyclic data connection detected on node "${node.label || node.id}".`,
    })
    return { jinja: 'false', staticValue: false, isStatic: true }
  }

  visiting.add(node.id)
  try {
    const cfg = node.config

    if (node.type === 'macro.input') {
      const bound = ctx.scope.macroParamBindings?.get(handleId)
      if (bound) return bound
      return { jinja: sanitizeIdentifier(handleId) || 'none', isStatic: false }
    }

    if (node.type === 'trigger.state') {
      if (handleId === 'entity_id') return { jinja: 'trigger.entity_id', isStatic: false }
      return { jinja: 'trigger.to_state.state', isStatic: false }
    }

    if (node.type === 'trigger.numeric_state') {
      return { jinja: '(trigger.to_state.state | float(0))', isStatic: false }
    }

    if (node.type === 'trigger.event') {
      return { jinja: 'trigger.event.data', isStatic: false }
    }

    if (node.type === 'trigger.virtual_button') {
      const btnId = String(cfg.buttonId ?? '').trim() || 'custom_button'
      return {
        jinja: cfg.mode === 'input_button' ? 'trigger.entity_id' : `trigger.event.data.button_id | default(${escapeJinjaString(btnId)})`,
        isStatic: false,
      }
    }

    if (node.type === 'flow.repeat') {
      if (handleId === 'item') return { jinja: 'repeat.item', isStatic: false }
      return { jinja: 'repeat.index', isStatic: false }
    }

    if (node.type === 'var.get' || node.type === 'var.set') {
      const varName = String(cfg.varName ?? '').trim()
      if (!varName || !VALID_VAR_RE.test(varName)) {
        if (!node.yamlOverride?.enabled) {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'INVALID_VARIABLE',
            nodeId: node.id,
            messageNb: `Node "${node.label || node.id}" mangler et gyldig variabelnavn.`,
            messageEn: `Node "${node.label || node.id}" requires a valid variable name.`,
          })
        }
        return { jinja: 'none', isStatic: false }
      }
      return { jinja: varName, isStatic: false }
    }

    if (node.type === 'data.constant') {
      const valueType = String(cfg.valueType ?? 'number')
      const rawVal = String(cfg.value ?? '')
      return {
        jinja: literalToJinja(rawVal, valueType),
        staticValue: literalToYamlValue(rawVal, valueType),
        isStatic: true,
      }
    }

    if (node.type === 'data.get_state') {
      const entityInput = resolveDataInput(ctx, node, 'entity_in', visiting)
      const entityId = String(cfg.entity_id ?? '').trim()
      const entityExpr = entityInput ? entityInput.jinja : escapeJinjaString(entityId)
      const attribute = String(cfg.attribute ?? '').trim()
      const base = attribute
        ? `state_attr(${entityExpr}, ${escapeJinjaString(attribute)})`
        : `states(${entityExpr})`
      const jinja = cfg.asNumber ? `(${base} | float(0))` : base
      return { jinja, isStatic: false }
    }

    if (node.type === 'data.compare') {
      const op = String(cfg.operator ?? '>')
      const allowed = new Set(['==', '!=', '>', '>=', '<', '<='])
      const safeOp = allowed.has(op) ? op : '=='
      const inA = resolveDataInput(ctx, node, 'a', visiting)
      const inB = resolveDataInput(ctx, node, 'b', visiting)
      const fallbackA = String(cfg.fallbackA ?? '').trim()
      const fallbackB = String(cfg.fallbackB ?? '').trim()
      const rawA = inA
        ? inA.jinja
        : fallbackA && Number.isFinite(Number(fallbackA))
          ? fallbackA
          : escapeJinjaString(fallbackA)
      const rawB = inB
        ? inB.jinja
        : fallbackB && Number.isFinite(Number(fallbackB))
          ? fallbackB
          : escapeJinjaString(fallbackB)

      const isNumericOp = safeOp === '>' || safeOp === '>=' || safeOp === '<' || safeOp === '<='
      const left = isNumericOp ? coerceExpressionAsNumber(rawA) : rawA
      const right = isNumericOp ? coerceExpressionAsNumber(rawB) : rawB
      return { jinja: `(${left} ${safeOp} ${right})`, isStatic: false }
    }

    if (node.type === 'data.time_condition') {
      const after = String(cfg.after ?? '').trim()
      const before = String(cfg.before ?? '').trim()
      const nowTime = "now().strftime('%H:%M:%S')"
      if (after && before) {
        if (after <= before) {
          return { jinja: `(${nowTime} >= ${escapeJinjaString(after)} and ${nowTime} < ${escapeJinjaString(before)})`, isStatic: false }
        }
        return { jinja: `(${nowTime} >= ${escapeJinjaString(after)} or ${nowTime} < ${escapeJinjaString(before)})`, isStatic: false }
      }
      if (after) return { jinja: `(${nowTime} >= ${escapeJinjaString(after)})`, isStatic: false }
      if (before) return { jinja: `(${nowTime} < ${escapeJinjaString(before)})`, isStatic: false }
      return { jinja: 'true', isStatic: false }
    }

    if (node.type === 'data.logic') {
      const op = String(cfg.operator ?? 'and')
      const inA = resolveDataInput(ctx, node, 'a', visiting)
      const exprA = inA ? inA.jinja : 'false'
      if (op === 'not') return { jinja: `(not (${exprA}))`, isStatic: false }
      const inB = resolveDataInput(ctx, node, 'b', visiting)
      const exprB = inB ? inB.jinja : 'false'
      const safeOp = op === 'or' ? 'or' : 'and'
      return { jinja: `((${exprA}) ${safeOp} (${exprB}))`, isStatic: false }
    }

    if (node.type === 'data.math') {
      const op = String(cfg.operator ?? 'add')
      const inA = resolveDataInput(ctx, node, 'a', visiting)
      const inB = resolveDataInput(ctx, node, 'b', visiting)
      const exprA = coerceExpressionAsNumber(inA ? inA.jinja : String(cfg.fallbackA ?? '0'))
      const exprB = coerceExpressionAsNumber(inB ? inB.jinja : String(cfg.fallbackB ?? '1'))
      switch (op) {
        case 'sub':
          return { jinja: `(${exprA} - ${exprB})`, isStatic: false }
        case 'mul':
          return { jinja: `(${exprA} * ${exprB})`, isStatic: false }
        case 'div':
          return { jinja: `(${exprA} / (${exprB} if ${exprB} != 0 else 1))`, isStatic: false }
        case 'round':
          return { jinja: `(${exprA} | round(${exprB} | int(0)))`, isStatic: false }
        case 'min':
          return { jinja: `([${exprA}, ${exprB}] | min)`, isStatic: false }
        case 'max':
          return { jinja: `([${exprA}, ${exprB}] | max)`, isStatic: false }
        default:
          return { jinja: `(${exprA} + ${exprB})`, isStatic: false }
      }
    }

    if (node.type === 'raw.yaml' && node.config.role === 'condition') {
      return { jinja: 'true', isStatic: false }
    }

    return { jinja: 'none', staticValue: null, isStatic: true }
  } finally {
    visiting.delete(node.id)
  }
}

function recordNodeYaml(
  ctx: CompileContext,
  node: VanaheimNode,
  section: NodeYamlResult['section'],
  generatedYaml: string,
  expectedRoot: 'mapping' | 'mapping_or_list' = 'mapping'
): { overriddenValue?: unknown; overrideError?: string } {
  if (ctx.scope.activeMacro) {
    return {}
  }
  if (!node.yamlOverride?.enabled) {
    ctx.nodeYamlById[node.id] = {
      nodeId: node.id,
      section,
      generatedYaml,
      effectiveYaml: generatedYaml,
      isOverridden: false,
    }
    return {}
  }

  const parsed = validateYamlFragment(node.yamlOverride.raw, expectedRoot)
  if (parsed.ok) {
    ctx.nodeYamlById[node.id] = {
      nodeId: node.id,
      section,
      generatedYaml,
      effectiveYaml: formatYaml(parsed.value),
      isOverridden: true,
    }
    return { overriddenValue: parsed.value }
  }

  ctx.diagnostics.push({
    severity: 'error',
    code: 'INVALID_YAML_OVERRIDE',
    nodeId: node.id,
    messageNb: `Ugyldig YAML-overstyring på "${node.label || node.id}": ${parsed.error}`,
    messageEn: `Invalid YAML override on "${node.label || node.id}": ${parsed.error}`,
  })
  ctx.nodeYamlById[node.id] = {
    nodeId: node.id,
    section,
    generatedYaml,
    effectiveYaml: node.yamlOverride.raw,
    isOverridden: true,
    overrideError: parsed.error,
  }
  return { overrideError: parsed.error }
}

function buildTriggerObject(ctx: CompileContext, node: VanaheimNode, triggerId?: string): Record<string, unknown> {
  const cfg = node.config
  let base: Record<string, unknown>

  if (node.type === 'trigger.state') {
    const entityId = String(cfg.entity_id ?? '').trim()
    if (!entityId && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_ENTITY',
        nodeId: node.id,
        messageNb: `Trigger "${node.label || node.id}" mangler entitet (entity_id).`,
        messageEn: `Trigger "${node.label || node.id}" is missing an entity_id.`,
      })
    }
    base = { trigger: 'state', entity_id: entityId || 'binary_sensor.example' }
    if (String(cfg.from ?? '').trim()) base.from = String(cfg.from).trim()
    if (String(cfg.to ?? '').trim()) base.to = String(cfg.to).trim()
    if (String(cfg.forDuration ?? '').trim()) base.for = String(cfg.forDuration).trim()
  } else if (node.type === 'trigger.numeric_state') {
    const entityId = String(cfg.entity_id ?? '').trim()
    const above = String(cfg.above ?? '').trim()
    const below = String(cfg.below ?? '').trim()
    if (!entityId && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_ENTITY',
        nodeId: node.id,
        messageNb: `Numerisk trigger "${node.label || node.id}" mangler entitet.`,
        messageEn: `Numeric trigger "${node.label || node.id}" is missing an entity_id.`,
      })
    }
    if (!above && !below && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_THRESHOLD',
        nodeId: node.id,
        messageNb: `Numerisk trigger "${node.label || node.id}" må ha enten "over" eller "under".`,
        messageEn: `Numeric trigger "${node.label || node.id}" requires either "above" or "below".`,
      })
    }
    base = { trigger: 'numeric_state', entity_id: entityId || 'sensor.example' }
    if (String(cfg.attribute ?? '').trim()) base.attribute = String(cfg.attribute).trim()
    if (above) base.above = Number.isFinite(Number(above)) ? Number(above) : above
    if (below) base.below = Number.isFinite(Number(below)) ? Number(below) : below
    if (String(cfg.forDuration ?? '').trim()) base.for = String(cfg.forDuration).trim()
  } else if (node.type === 'trigger.time') {
    const at = normalizeTimeString(cfg.at)
    if (!at && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_TIME',
        nodeId: node.id,
        messageNb: `Klokkeslett-trigger "${node.label || node.id}" mangler tidspunkt.`,
        messageEn: `Time trigger "${node.label || node.id}" is missing an "at" time.`,
      })
    }
    base = { trigger: 'time', at: at || '07:00:00' }
  } else if (node.type === 'trigger.event') {
    const eventType = String(cfg.event_type ?? '').trim()
    if (!eventType && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_EVENT_TYPE',
        nodeId: node.id,
        messageNb: `Hendelsestrigger "${node.label || node.id}" mangler event_type.`,
        messageEn: `Event trigger "${node.label || node.id}" is missing event_type.`,
      })
    }
    base = { trigger: 'event', event_type: eventType || 'custom_event' }
    const parsedData = parseJsonObjectString(cfg.event_data)
    if (!parsedData.ok && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'INVALID_JSON',
        nodeId: node.id,
        messageNb: `Ugyldig JSON i event_data på "${node.label || node.id}".`,
        messageEn: `Invalid JSON in event_data on "${node.label || node.id}".`,
      })
    } else if (parsedData.ok && Object.keys(parsedData.value).length > 0) {
      base.event_data = parsedData.value
    }
  } else if (node.type === 'trigger.virtual_button') {
    if (cfg.mode === 'input_button') {
      const entityId = String(cfg.entity_id ?? '').trim()
      if (!entityId && !node.yamlOverride?.enabled) {
        ctx.diagnostics.push({
          severity: 'error',
          code: 'MISSING_ENTITY',
          nodeId: node.id,
          messageNb: `Egen knapp "${node.label || node.id}" mangler input_button/button entity_id.`,
          messageEn: `Custom Button "${node.label || node.id}" is missing a button/input_button entity_id.`,
        })
      }
      base = { trigger: 'state', entity_id: entityId || 'input_button.example' }
    } else {
      const btnId = String(cfg.buttonId ?? '').trim()
      if (!btnId && !node.yamlOverride?.enabled) {
        ctx.diagnostics.push({
          severity: 'error',
          code: 'MISSING_BUTTON_ID',
          nodeId: node.id,
          messageNb: `Egen knapp "${node.label || node.id}" mangler knapp-ID.`,
          messageEn: `Custom Button "${node.label || node.id}" is missing a button_id.`,
        })
      }
      base = {
        trigger: 'event',
        event_type: 'vanaheim_button_press',
        event_data: { button_id: btnId || 'custom_button' },
      }
    }
  } else if (node.type === 'raw.yaml') {
    const parsed = validateYamlFragment(String(cfg.raw ?? ''), 'mapping')
    if (parsed.ok) {
      base = { ...(parsed.value as Record<string, unknown>) }
    } else {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'INVALID_RAW_YAML',
        nodeId: node.id,
        messageNb: `Ugyldig YAML på rå node "${node.label || node.id}": ${parsed.error}`,
        messageEn: `Invalid YAML on raw node "${node.label || node.id}": ${parsed.error}`,
      })
      base = { trigger: 'event', event_type: 'invalid_yaml' }
    }
  } else {
    base = { trigger: 'event', event_type: 'unknown' }
  }

  if (triggerId) base.id = triggerId

  const generatedYaml = formatYaml(base)
  const override = recordNodeYaml(ctx, node, 'trigger', generatedYaml, 'mapping')
  if (override.overriddenValue) {
    const ov = { ...(override.overriddenValue as Record<string, unknown>) }
    if (triggerId && !ov.id) ov.id = triggerId
    if (!ctx.scope.activeMacro) {
      ctx.nodeYamlById[node.id].effectiveYaml = formatYaml(ov)
    }
    return ov
  }
  return base
}

function getNextExecNodeId(ctx: CompileContext, nodeId: string, handleId: string): string | null {
  const edges = ctx.scope.outgoingByNodePin.get(pinKey(nodeId, handleId))
  if (!edges || edges.length === 0) return null
  return edges[0].target
}

function buildLeafActionObject(ctx: CompileContext, node: VanaheimNode): Record<string, unknown>[] {
  const cfg = node.config
  let generated: Record<string, unknown>[] = []
  let section: NodeYamlResult['section'] = 'action'

  if (node.type === 'action.call_service') {
    const actionName = String(cfg.action ?? '').trim()
    if (!actionName && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_ACTION',
        nodeId: node.id,
        messageNb: `Tjenestekall "${node.label || node.id}" mangler handling (f.eks. light.turn_on).`,
        messageEn: `Service call "${node.label || node.id}" is missing an action (e.g. light.turn_on).`,
      })
    }
    const entityInput = resolveDataInput(ctx, node, 'entity_in', new Set())
    const dataInput = resolveDataInput(ctx, node, 'data_in', new Set())
    const entityId = entityInput
      ? entityInput.isStatic
        ? String(entityInput.staticValue ?? '')
        : `{{ ${entityInput.jinja} }}`
      : String(cfg.entity_id ?? '').trim()

    const step: Record<string, unknown> = { action: actionName || 'homeassistant.turn_on' }
    if (entityId) step.target = { entity_id: entityId }
    if (dataInput) {
      step.data = `{{ ${dataInput.jinja} }}`
    } else {
      const parsed = parseJsonObjectString(cfg.dataJson)
      if (!parsed.ok && !node.yamlOverride?.enabled) {
        ctx.diagnostics.push({
          severity: 'error',
          code: 'INVALID_JSON',
          nodeId: node.id,
          messageNb: `Ugyldig JSON i tjenestedata på "${node.label || node.id}".`,
          messageEn: `Invalid JSON in service data on "${node.label || node.id}".`,
        })
      } else if (parsed.ok && Object.keys(parsed.value).length > 0) {
        step.data = parsed.value
      }
    }
    if (cfg.continueOnError === true) step.continue_on_error = true
    const respVar = String(cfg.responseVariable ?? '').trim()
    if (respVar) {
      if (VALID_VAR_RE.test(respVar)) {
        step.response_variable = respVar
      } else if (!node.yamlOverride?.enabled) {
        ctx.diagnostics.push({
          severity: 'error',
          code: 'INVALID_VARIABLE',
          nodeId: node.id,
          messageNb: `Ugyldig response_variable "${respVar}" på "${node.label || node.id}".`,
          messageEn: `Invalid response_variable "${respVar}" on "${node.label || node.id}".`,
        })
      }
    }
    generated = [step]
  } else if (node.type === 'action.delay') {
    const durInput = resolveDataInput(ctx, node, 'duration_in', new Set())
    const durValue = durInput
      ? durInput.isStatic
        ? String(durInput.staticValue ?? '00:00:10')
        : `{{ ${durInput.jinja} }}`
      : String(cfg.duration ?? '00:00:30').trim() || '00:00:30'
    generated = [{ delay: durValue }]
  } else if (node.type === 'action.stop') {
    const step: Record<string, unknown> = {
      stop: String(cfg.reason ?? '').trim() || 'Stopped by Blueprint',
    }
    if (cfg.isError === true) step.error = true
    generated = [step]
  } else if (node.type === 'var.set') {
    section = 'variable'
    const varName = String(cfg.varName ?? '').trim()
    if ((!varName || !VALID_VAR_RE.test(varName)) && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'INVALID_VARIABLE',
        nodeId: node.id,
        messageNb: `Sett variabel "${node.label || node.id}" mangler et gyldig variabelnavn.`,
        messageEn: `Set Variable "${node.label || node.id}" requires a valid variable name.`,
      })
    }
    const valInput = resolveDataInput(ctx, node, 'value', new Set())
    const varDef = ctx.graph.variables.find((v) => v.name === varName)
    let compiledVal: unknown
    if (valInput) {
      compiledVal = valInput.isStatic ? valInput.staticValue : `{{ ${valInput.jinja} }}`
    } else {
      compiledVal = literalToYamlValue(String(cfg.fallbackValue ?? ''), varDef?.type ?? 'string')
    }
    generated = [{ variables: { [varName || 'var_name']: compiledVal } }]
  } else if (node.type === 'ha.helper_set') {
    section = 'variable'
    const domain = String(cfg.helperDomain ?? 'input_boolean')
    const entityInput = resolveDataInput(ctx, node, 'entity_in', new Set())
    const valInput = resolveDataInput(ctx, node, 'value_in', new Set())
    const entityId = entityInput
      ? entityInput.isStatic
        ? String(entityInput.staticValue ?? '')
        : `{{ ${entityInput.jinja} }}`
      : String(cfg.entity_id ?? '').trim()

    if (!entityId && !node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_ENTITY',
        nodeId: node.id,
        messageNb: `HA-hjelper "${node.label || node.id}" mangler entity_id.`,
        messageEn: `HA Helper "${node.label || node.id}" is missing an entity_id.`,
      })
    }

    const rawVal = String(cfg.value ?? '').trim()
    let step: Record<string, unknown>
    if (domain === 'input_boolean') {
      const turnOn = valInput
        ? valInput.isStatic
          ? Boolean(valInput.staticValue)
          : null
        : rawVal !== 'off' && rawVal !== 'false'
      step = {
        action:
          turnOn === null
            ? `input_boolean.turn_{{ 'on' if (${valInput!.jinja}) else 'off' }}`
            : turnOn
              ? 'input_boolean.turn_on'
              : 'input_boolean.turn_off',
        target: { entity_id: entityId || 'input_boolean.example' },
      }
    } else if (domain === 'input_number') {
      const value = valInput
        ? valInput.isStatic
          ? valInput.staticValue
          : `{{ ${valInput.jinja} }}`
        : Number.isFinite(Number(rawVal))
          ? Number(rawVal)
          : 0
      step = {
        action: 'input_number.set_value',
        target: { entity_id: entityId || 'input_number.example' },
        data: { value },
      }
    } else if (domain === 'input_select') {
      const option = valInput
        ? valInput.isStatic
          ? String(valInput.staticValue ?? '')
          : `{{ ${valInput.jinja} }}`
        : rawVal
      step = {
        action: 'input_select.select_option',
        target: { entity_id: entityId || 'input_select.example' },
        data: { option },
      }
    } else if (domain === 'counter') {
      const op = rawVal === 'decrement' || rawVal === 'reset' ? rawVal : 'increment'
      step = {
        action: `counter.${op}`,
        target: { entity_id: entityId || 'counter.example' },
      }
    } else {
      const value = valInput
        ? valInput.isStatic
          ? String(valInput.staticValue ?? '')
          : `{{ ${valInput.jinja} }}`
        : rawVal
      step = {
        action: 'input_text.set_value',
        target: { entity_id: entityId || 'input_text.example' },
        data: { value },
      }
    }
    if (cfg.continueOnError === true) step.continue_on_error = true
    generated = [step]
  } else if (node.type === 'raw.yaml') {
    section = 'raw'
    const parsed = validateYamlFragment(String(cfg.raw ?? ''), 'mapping_or_list')
    if (parsed.ok) {
      generated = Array.isArray(parsed.value)
        ? (parsed.value as Record<string, unknown>[])
        : [parsed.value as Record<string, unknown>]
    } else {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'INVALID_RAW_YAML',
        nodeId: node.id,
        messageNb: `Ugyldig YAML på rå node "${node.label || node.id}": ${parsed.error}`,
        messageEn: `Invalid YAML on raw node "${node.label || node.id}": ${parsed.error}`,
      })
      generated = [{ action: 'invalid_yaml' }]
    }
  }

  const generatedYaml = formatYaml(generated.length === 1 ? generated[0] : generated)
  const override = recordNodeYaml(ctx, node, section, generatedYaml, 'mapping_or_list')
  if (override.overriddenValue) {
    return Array.isArray(override.overriddenValue)
      ? (override.overriddenValue as Record<string, unknown>[])
      : [override.overriddenValue as Record<string, unknown>]
  }
  return generated
}

function compileMacroCall(ctx: CompileContext, node: VanaheimNode): Record<string, unknown>[] {
  const macroId = String(node.config.macroId ?? '').trim()
  const macro = (ctx.graph.macros ?? []).find((m) => m.id === macroId)
  if (!macro) {
    if (!node.yamlOverride?.enabled) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_MACRO',
        nodeId: node.id,
        messageNb: `Makrokall "${node.label || node.id}" peker til en makro som ikke finnes.`,
        messageEn: `Macro call "${node.label || node.id}" references a missing macro.`,
      })
    }
    const fallbackYaml = formatYaml({ alias: `Missing macro: ${macroId || '?'}` })
    const override = recordNodeYaml(ctx, node, 'macro', fallbackYaml, 'mapping_or_list')
    if (override.overriddenValue) {
      return Array.isArray(override.overriddenValue)
        ? (override.overriddenValue as Record<string, unknown>[])
        : [override.overriddenValue as Record<string, unknown>]
    }
    return []
  }

  if (ctx.macroCallStack.has(macro.id) || ctx.macroCallStack.size >= MAX_MACRO_DEPTH) {
    ctx.diagnostics.push({
      severity: 'error',
      code: 'MACRO_RECURSION',
      nodeId: node.id,
      messageNb: `Rekursivt makrokall oppdaget for "${macro.name}" (maks dybde ${MAX_MACRO_DEPTH}).`,
      messageEn: `Recursive macro call detected for "${macro.name}" (max depth ${MAX_MACRO_DEPTH}).`,
    })
    recordNodeYaml(ctx, node, 'macro', '# Recursive macro error', 'mapping_or_list')
    return []
  }

  const paramBindings = new Map<string, DataExprResult>()
  const paramVars: Record<string, unknown> = {}
  const paramValues = isPlainRecord(node.config.paramValues) ? node.config.paramValues : {}
  for (const pin of macro.inputs) {
    if (pin.type === 'exec') continue
    const incoming = resolveDataInput(ctx, node, pin.id, new Set())
    const varKey = sanitizeIdentifier(pin.id)
    if (incoming) {
      paramVars[varKey] = incoming.isStatic ? incoming.staticValue : `{{ ${incoming.jinja} }}`
      paramBindings.set(pin.id, { jinja: varKey, isStatic: false })
    } else if (paramValues[pin.id] !== undefined && String(paramValues[pin.id]).trim() !== '') {
      const raw = String(paramValues[pin.id])
      paramVars[varKey] = literalToYamlValue(raw, pin.type)
      paramBindings.set(pin.id, { jinja: varKey, isStatic: false })
    }
  }

  const macroScope = createScope(macro.nodes, macro.edges, macro, paramBindings)
  const macroCtx: CompileContext = {
    ...ctx,
    pinCtx: { ...ctx.pinCtx, activeMacro: macro },
    scope: macroScope,
    macroCallStack: new Set([...ctx.macroCallStack, macro.id]),
  }

  const inputNode = macro.nodes.find((n) => n.type === 'macro.input')
  const inlinedSteps: Record<string, unknown>[] = []
  if (Object.keys(paramVars).length > 0) {
    inlinedSteps.push({ alias: `Macro: ${macro.name} (inputs)`, variables: paramVars })
  }
  if (inputNode) {
    const firstId = getNextExecNodeId(macroCtx, inputNode.id, 'exec_out')
    const bodySteps = compileExecChain(macroCtx, firstId, [], new Set())
    inlinedSteps.push(...bodySteps)
  }

  const generatedYaml = formatYaml(inlinedSteps.length === 1 ? inlinedSteps[0] : inlinedSteps)
  const override = recordNodeYaml(ctx, node, 'macro', generatedYaml, 'mapping_or_list')
  if (override.overriddenValue) {
    return Array.isArray(override.overriddenValue)
      ? (override.overriddenValue as Record<string, unknown>[])
      : [override.overriddenValue as Record<string, unknown>]
  }
  return inlinedSteps
}

function compileExecChain(
  ctx: CompileContext,
  startNodeId: string | null,
  basePath: PathSegment[],
  activePath: Set<string>,
  stopAtNodeIds?: Set<string>
): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = []
  let currentId = startNodeId

  while (currentId) {
    if (stopAtNodeIds?.has(currentId)) break
    if (activePath.has(currentId)) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'EXEC_CYCLE',
        nodeId: currentId,
        messageNb: `Ulovlig løkke (sykel) i kjøreflyten på node "${currentId}". Bruk en eksplisitt Repeat-node i stedet.`,
        messageEn: `Illegal execution cycle detected at node "${currentId}". Use an explicit Repeat node instead.`,
      })
      break
    }

    const node = ctx.scope.nodeMap.get(currentId)
    if (!node) break
    if (node.type === 'macro.output') break
    if (node.disabled) {
      ctx.diagnostics.push({
        severity: 'warning',
        code: 'DISABLED_NODE',
        nodeId: node.id,
        messageNb: `Node "${node.label || node.id}" er deaktivert og hoppet over i kompileringen.`,
        messageEn: `Node "${node.label || node.id}" is disabled and skipped during compilation.`,
      })
      break
    }

    const nextActive = new Set(activePath)
    nextActive.add(currentId)

    // 1. Branch (If / Else)
    if (node.type === 'flow.branch') {
      const condInput = resolveDataInput(ctx, node, 'condition', new Set())
      const incomingCond = ctx.scope.incomingByNodePin.get(pinKey(node.id, 'condition'))
      const sourceRawCond =
        incomingCond && incomingCond.length > 0 ? ctx.scope.nodeMap.get(incomingCond[0].source) : undefined

      let ifList: Record<string, unknown>[]
      if (sourceRawCond && sourceRawCond.type === 'raw.yaml' && sourceRawCond.config.role === 'condition') {
        const rawParsed = validateYamlFragment(
          sourceRawCond.yamlOverride?.enabled ? sourceRawCond.yamlOverride.raw : String(sourceRawCond.config.raw ?? ''),
          'mapping'
        )
        ifList = rawParsed.ok
          ? [rawParsed.value as Record<string, unknown>]
          : [{ condition: 'template', value_template: '{{ false }}' }]
      } else if (sourceRawCond && sourceRawCond.type === 'data.time_condition') {
        const timeCondObj = buildTimeConditionObject(sourceRawCond.config)
        const override = sourceRawCond.yamlOverride?.enabled
          ? validateYamlFragment(sourceRawCond.yamlOverride.raw, 'mapping')
          : null
        ifList = [override && override.ok ? (override.value as Record<string, unknown>) : timeCondObj]
      } else if (condInput) {
        ifList = [{ condition: 'template', value_template: `{{ ${condInput.jinja} }}` }]
      } else {
        ctx.diagnostics.push({
          severity: 'warning',
          code: 'UNCONNECTED_CONDITION',
          nodeId: node.id,
          messageNb: `Forgrening "${node.label || node.id}" mangler tilkoblet betingelse — bruker standardverdi.`,
          messageEn: `Branch "${node.label || node.id}" has no connected condition — using fallback value.`,
        })
        const fallback = node.config.fallbackCondition === false ? 'false' : 'true'
        ifList = [{ condition: 'template', value_template: `{{ ${fallback} }}` }]
      }

      const stepIndex = result.length
      const branchPath = [...basePath, stepIndex]
      const thenSteps = compileExecChain(ctx, getNextExecNodeId(ctx, node.id, 'true_out'), [...branchPath, 'then'], nextActive)
      const elseSteps = compileExecChain(ctx, getNextExecNodeId(ctx, node.id, 'false_out'), [...branchPath, 'else'], nextActive)

      const branchObj: Record<string, unknown> = { if: ifList, then: thenSteps }
      if (elseSteps.length > 0) branchObj.else = elseSteps

      const generatedYaml = formatYaml(branchObj)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      result.push((override.overriddenValue as Record<string, unknown>) ?? branchObj)
      recordPath(ctx, node.id, branchPath)
      break
    }

    // 2. Switch / Choose
    if (node.type === 'flow.switch') {
      const cases = normalizeSwitchCases(node.config.cases)
      const valInput = resolveDataInput(ctx, node, 'value', new Set())
      const fallbackVal = String(node.config.fallbackValue ?? '').trim()
      const valExpr = valInput ? valInput.jinja : escapeJinjaString(fallbackVal)

      const stepIndex = result.length
      const switchPath = [...basePath, stepIndex]
      const chooseList: Record<string, unknown>[] = []
      cases.forEach((c, idx) => {
        const matchRaw = c.matchValue.trim()
        const matchExpr =
          matchRaw !== '' && Number.isFinite(Number(matchRaw)) ? matchRaw : escapeJinjaString(matchRaw)
        const seq = compileExecChain(
          ctx,
          getNextExecNodeId(ctx, node.id, `case_${idx}`),
          [...switchPath, 'choose', chooseList.length, 'sequence'],
          nextActive
        )
        chooseList.push({
          conditions: [{ condition: 'template', value_template: `{{ (${valExpr}) == (${matchExpr}) }}` }],
          sequence: seq,
        })
      })
      const defaultSeq = compileExecChain(
        ctx,
        getNextExecNodeId(ctx, node.id, 'default_out'),
        [...switchPath, 'default'],
        nextActive
      )
      const switchObj: Record<string, unknown> = { choose: chooseList }
      if (defaultSeq.length > 0) switchObj.default = defaultSeq

      const generatedYaml = formatYaml(switchObj)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      result.push((override.overriddenValue as Record<string, unknown>) ?? switchObj)
      recordPath(ctx, node.id, switchPath)
      break
    }

    // 3. Sequence
    if (node.type === 'flow.sequence') {
      const count = Math.max(2, Math.min(5, Math.round(Number(node.config.stepCount ?? 2))))
      const startIndex = result.length
      const allSteps: Record<string, unknown>[] = []
      const branchPaths = new Map<string, PathSegment[][]>()

      for (let i = 0; i < count; i++) {
        const subCtx: CompileContext = { ...ctx, astPathsByNodeId: new Map() }
        const sub = compileExecChain(subCtx, getNextExecNodeId(ctx, node.id, `then_${i}`), [], nextActive)
        const baseOffset = startIndex + allSteps.length
        for (const [subNodeId, paths] of subCtx.astPathsByNodeId.entries()) {
          const shifted = paths.map((p) =>
            p.length > 0 && typeof p[0] === 'number'
              ? [...basePath, baseOffset + p[0], ...p.slice(1)]
              : [...basePath, baseOffset, ...p]
          )
          branchPaths.set(subNodeId, [...(branchPaths.get(subNodeId) ?? []), ...shifted])
        }
        allSteps.push(...sub)
      }

      const generatedYaml = formatYaml(allSteps)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping_or_list')
      if (override.overriddenValue) {
        const overridden = Array.isArray(override.overriddenValue)
          ? (override.overriddenValue as Record<string, unknown>[])
          : [override.overriddenValue as Record<string, unknown>]
        for (const step of overridden) {
          recordPath(ctx, node.id, [...basePath, result.length])
          result.push(step)
        }
        break
      }

      for (const [subNodeId, paths] of branchPaths.entries()) {
        for (const p of paths) recordPath(ctx, subNodeId, p)
      }
      result.push(...allSteps)
      if (allSteps.length > 0) recordPath(ctx, node.id, [...basePath, startIndex])
      break
    }

    // 4. Parallel
    if (node.type === 'flow.parallel') {
      const count = Math.max(2, Math.min(4, Math.round(Number(node.config.branchCount ?? 2))))
      const stepIndex = result.length
      const parallelPath = [...basePath, stepIndex]
      const branches: Record<string, unknown>[] = []

      for (let i = 0; i < count; i++) {
        const seq = compileExecChain(
          ctx,
          getNextExecNodeId(ctx, node.id, `branch_${i}`),
          [...parallelPath, 'parallel', branches.length, 'sequence'],
          nextActive
        )
        if (seq.length > 0) {
          branches.push({ sequence: seq })
        }
      }

      const parallelObj: Record<string, unknown> = { parallel: branches }
      const generatedYaml = formatYaml(parallelObj)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      result.push((override.overriddenValue as Record<string, unknown>) ?? parallelObj)
      recordPath(ctx, node.id, parallelPath)

      currentId = getNextExecNodeId(ctx, node.id, 'after_out')
      activePath = nextActive
      continue
    }

    // 5. Repeat Loop (Count / While / Until / For Each)
    if (node.type === 'flow.repeat') {
      const mode = String(node.config.mode ?? 'count')
      const stepIndex = result.length
      const repeatPath = [...basePath, stepIndex]
      const seq = compileExecChain(
        ctx,
        getNextExecNodeId(ctx, node.id, 'loop_body'),
        [...repeatPath, 'repeat', 'sequence'],
        nextActive
      )

      const repeatConfig: Record<string, unknown> = {}
      if (mode === 'while') {
        const condInput = resolveDataInput(ctx, node, 'condition', new Set())
        repeatConfig.while = [
          { condition: 'template', value_template: `{{ ${condInput ? condInput.jinja : 'false'} }}` },
        ]
      } else if (mode === 'until') {
        const condInput = resolveDataInput(ctx, node, 'condition', new Set())
        repeatConfig.until = [
          { condition: 'template', value_template: `{{ ${condInput ? condInput.jinja : 'true'} }}` },
        ]
      } else if (mode === 'for_each') {
        const itemsInput = resolveDataInput(ctx, node, 'items_in', new Set())
        if (itemsInput) {
          repeatConfig.for_each = itemsInput.isStatic ? itemsInput.staticValue : `{{ ${itemsInput.jinja} }}`
        } else {
          const parsedArr = parseJsonArrayString(node.config.itemsJson)
          if (!parsedArr.ok && !node.yamlOverride?.enabled) {
            ctx.diagnostics.push({
              severity: 'error',
              code: 'INVALID_JSON',
              nodeId: node.id,
              messageNb: `Ugyldig JSON-liste i Repeat (for_each) på "${node.label || node.id}".`,
              messageEn: `Invalid JSON array in Repeat (for_each) on "${node.label || node.id}".`,
            })
          }
          repeatConfig.for_each = parsedArr.ok ? parsedArr.value : []
        }
      } else {
        const countInput = resolveDataInput(ctx, node, 'count_in', new Set())
        const rawCount = Number(node.config.count ?? 3)
        repeatConfig.count = countInput
          ? countInput.isStatic
            ? countInput.staticValue
            : `{{ ${countInput.jinja} | int(1) }}`
          : Number.isFinite(rawCount) && rawCount >= 1
            ? Math.round(rawCount)
            : 1
      }
      repeatConfig.sequence = seq

      const repeatObj: Record<string, unknown> = { repeat: repeatConfig }
      const generatedYaml = formatYaml(repeatObj)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      result.push((override.overriddenValue as Record<string, unknown>) ?? repeatObj)
      recordPath(ctx, node.id, repeatPath)

      currentId = getNextExecNodeId(ctx, node.id, 'completed')
      activePath = nextActive
      continue
    }

    // 6. Wait for Trigger / Template with Timeout branch
    if (node.type === 'flow.wait_for_trigger') {
      const cfg = node.config
      const waitKind = String(cfg.waitKind ?? 'state')
      const timeoutInput = resolveDataInput(ctx, node, 'timeout_in', new Set())
      const timeoutVal = timeoutInput
        ? timeoutInput.isStatic
          ? String(timeoutInput.staticValue ?? '')
          : `{{ ${timeoutInput.jinja} }}`
        : String(cfg.timeout ?? '').trim()

      const waitStep: Record<string, unknown> = {}
      if (waitKind === 'template') {
        waitStep.wait_template = String(cfg.template ?? '').trim() || '{{ true }}'
      } else {
        const entityId = String(cfg.entity_id ?? '').trim()
        if (!entityId && !node.yamlOverride?.enabled) {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'MISSING_ENTITY',
            nodeId: node.id,
            messageNb: `Vent på hendelse "${node.label || node.id}" mangler entitet.`,
            messageEn: `Wait for Trigger "${node.label || node.id}" is missing an entity_id.`,
          })
        }
        const trg: Record<string, unknown> = { trigger: 'state', entity_id: entityId || 'binary_sensor.example' }
        if (String(cfg.to ?? '').trim()) trg.to = String(cfg.to).trim()
        if (String(cfg.forDuration ?? '').trim()) trg.for = String(cfg.forDuration).trim()
        waitStep.wait_for_trigger = [trg]
      }
      if (timeoutVal) {
        waitStep.timeout = timeoutVal
        waitStep.continue_on_timeout = cfg.continueOnTimeout !== false
      }

      const triggeredTarget = getNextExecNodeId(ctx, node.id, 'triggered_out')
      const timeoutTarget = getNextExecNodeId(ctx, node.id, 'timeout_out')

      const waitIdx = result.length
      const waitPath = [...basePath, waitIdx]

      if (timeoutTarget && timeoutTarget !== triggeredTarget) {
        // Explicit separate triggered vs timeout branches
        const branchIdx = waitIdx + 1
        const branchPath = [...basePath, branchIdx]
        const thenSteps = compileExecChain(ctx, triggeredTarget, [...branchPath, 'then'], nextActive)
        const elseSteps = compileExecChain(ctx, timeoutTarget, [...branchPath, 'else'], nextActive)
        const waitCheck = waitKind === 'template' ? '{{ wait.completed }}' : '{{ wait.trigger is not none }}'
        const routeStep: Record<string, unknown> = {
          if: [{ condition: 'template', value_template: waitCheck }],
          then: thenSteps,
          else: elseSteps,
        }
        const combined = [waitStep, routeStep]
        const generatedYaml = formatYaml(combined)
        const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping_or_list')
        if (override.overriddenValue) {
          const ov = Array.isArray(override.overriddenValue)
            ? (override.overriddenValue as Record<string, unknown>[])
            : [override.overriddenValue as Record<string, unknown>]
          for (const s of ov) {
            recordPath(ctx, node.id, [...basePath, result.length])
            result.push(s)
          }
        } else {
          result.push(waitStep, routeStep)
          recordPath(ctx, node.id, waitPath)
        }
        break
      }

      const generatedYaml = formatYaml(waitStep)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      result.push((override.overriddenValue as Record<string, unknown>) ?? waitStep)
      recordPath(ctx, node.id, waitPath)

      currentId = triggeredTarget ?? timeoutTarget
      activePath = nextActive
      continue
    }

    // 6b. Wait Until Clock Time (In -> Next)
    if (node.type === 'flow.wait_until_time') {
      const cfg = node.config
      const at = normalizeTimeString(cfg.at, '21:00:00')
      const timeout = String(cfg.timeout ?? '').trim()
      const step: Record<string, unknown> = {
        wait_for_trigger: [{ trigger: 'time', at }],
      }
      if (timeout) {
        step.timeout = timeout
        step.continue_on_timeout = cfg.continueOnTimeout !== false
      }
      ctx.diagnostics.push({
        severity: 'warning',
        code: 'VOLATILE_WAIT_UNTIL_TIME',
        nodeId: node.id,
        messageNb: `"${node.label || node.id}" (${at}) kompileres som wait_for_trigger i minnet og avbrytes ved HA-omstart eller ny deploy. Koble direkte etter Klokkeslett-trigger (uten timeout/gren) eller bruk Tidsplan for full omstartssikkerhet.`,
        messageEn: `"${node.label || node.id}" (${at}) compiles as an in-memory wait_for_trigger and is cancelled by HA restarts or reloads. Chain directly after a Time trigger (without timeout/branch) or use Schedule for full restart resilience.`,
      })
      const generatedYaml = formatYaml(step)
      const override = recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      const finalStep = (override.overriddenValue as Record<string, unknown>) ?? step
      recordPath(ctx, node.id, [...basePath, result.length])
      result.push(finalStep)
      currentId = getNextExecNodeId(ctx, node.id, 'exec_out')
      activePath = nextActive
      continue
    }

    // 7. Macro Call (inline subgraph)
    if (node.type === 'macro.call') {
      const steps = compileMacroCall(ctx, node)
      for (const step of steps) {
        recordPath(ctx, node.id, [...basePath, result.length])
        result.push(step)
      }
      currentId = getNextExecNodeId(ctx, node.id, 'exec_out')
      activePath = nextActive
      continue
    }

    // 8. Standard leaf actions (call_service, delay, stop, var.set, ha.helper_set, raw.yaml)
    const actions = buildLeafActionObject(ctx, node)
    for (const step of actions) {
      recordPath(ctx, node.id, [...basePath, result.length])
      result.push(step)
    }

    if (node.type === 'action.stop') break
    currentId = getNextExecNodeId(ctx, node.id, 'exec_out')
    activePath = nextActive
  }

  return result
}

function buildPerNodeYamlForRemainingNodes(ctx: CompileContext) {
  for (const node of ctx.scope.nodes) {
    if (ctx.nodeYamlById[node.id]) continue
    const def = getNodeDefinition(node.type)
    if (!def) continue

    if (def.category === 'trigger' || (node.type === 'raw.yaml' && node.config.role === 'trigger')) {
      buildTriggerObject(ctx, node)
      continue
    }

    if (
      def.category === 'action' ||
      node.type === 'var.set' ||
      node.type === 'ha.helper_set' ||
      (node.type === 'raw.yaml' && node.config.role === 'action')
    ) {
      buildLeafActionObject(ctx, node)
      continue
    }

    if (node.type === 'macro.call') {
      compileMacroCall(ctx, node)
      continue
    }

    if (node.type === 'flow.branch') {
      const condInput = resolveDataInput(ctx, node, 'condition', new Set())
      const generatedYaml = formatYaml({
        if: [{ condition: 'template', value_template: `{{ ${condInput ? condInput.jinja : 'true'} }}` }],
        then: [],
      })
      recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      continue
    }

    if (node.type === 'flow.switch') {
      const cases = normalizeSwitchCases(node.config.cases)
      const generatedYaml = formatYaml({
        choose: cases.map((c) => ({
          conditions: [{ condition: 'template', value_template: `{{ value == ${escapeJinjaString(c.matchValue)} }}` }],
          sequence: [],
        })),
      })
      recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      continue
    }

    if (node.type === 'flow.parallel') {
      const count = Math.max(2, Math.min(4, Math.round(Number(node.config.branchCount ?? 2))))
      const generatedYaml = formatYaml({ parallel: Array.from({ length: count }, () => ({ sequence: [] })) })
      recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      continue
    }

    if (node.type === 'flow.repeat') {
      const mode = String(node.config.mode ?? 'count')
      const preview =
        mode === 'count'
          ? { repeat: { count: Number(node.config.count ?? 3), sequence: [] } }
          : { repeat: { [mode]: [], sequence: [] } }
      recordNodeYaml(ctx, node, 'action', formatYaml(preview), 'mapping')
      continue
    }

    if (node.type === 'flow.wait_for_trigger') {
      const generatedYaml = formatYaml({
        wait_for_trigger: [{ trigger: 'state', entity_id: String(node.config.entity_id ?? 'binary_sensor.example') }],
        timeout: String(node.config.timeout ?? '00:05:00'),
      })
      recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping_or_list')
      continue
    }

    if (node.type === 'flow.wait_until_time') {
      const at = normalizeTimeString(node.config.at, '21:00:00')
      const generatedYaml = formatYaml({ wait_for_trigger: [{ trigger: 'time', at }] })
      recordNodeYaml(ctx, node, 'action', generatedYaml, 'mapping')
      continue
    }

    if (node.type === 'data.time_condition') {
      const generatedYaml = formatYaml(buildTimeConditionObject(node.config))
      recordNodeYaml(ctx, node, 'condition', generatedYaml, 'mapping')
      continue
    }

    if (node.type === 'trigger.schedule') {
      const startAt = normalizeTimeString(node.config.startAt, '19:00:00')
      const endAt = normalizeTimeString(node.config.endAt, '07:00:00')
      const generatedYaml = formatYaml([
        { trigger: 'time', at: startAt, id: `trg_${node.id}_start` },
        { trigger: 'time', at: endAt, id: `trg_${node.id}_end` },
      ])
      recordNodeYaml(ctx, node, 'trigger', generatedYaml, 'mapping_or_list')
      continue
    }

    if (node.type === 'flow.sequence') {
      recordNodeYaml(ctx, node, 'action', formatYaml([]), 'mapping_or_list')
      continue
    }

    if (node.type === 'raw.yaml' && node.config.role === 'condition') {
      const rawText = String(node.config.raw ?? '')
      const parsed = validateYamlFragment(rawText, 'mapping')
      const generatedYaml = parsed.ok ? formatYaml(parsed.value) : rawText
      recordNodeYaml(ctx, node, 'condition', generatedYaml, 'mapping')
      continue
    }

    // Pure data / variable / logic nodes
    const outPin = def.getPins(node.config, ctx.pinCtx).find((p) => p.direction === 'out')
    const expr = evaluateDataNode(ctx, node, outPin?.id ?? 'value', new Set())
    const isBool = outPin?.type === 'boolean'
    const previewObj = isBool
      ? { condition: 'template', value_template: `{{ ${expr.jinja} }}` }
      : {
          variables: {
            [node.id.replace(/[^a-z0-9_]/gi, '_')]: expr.isStatic
              ? expr.staticValue
              : `{{ ${expr.jinja} }}`,
          },
        }
    recordNodeYaml(ctx, node, isBool ? 'condition' : 'variable', formatYaml(previewObj), 'mapping')
  }
}

function validateEdges(ctx: CompileContext) {
  for (const edge of ctx.scope.edges) {
    const src = ctx.scope.nodeMap.get(edge.source)
    const dst = ctx.scope.nodeMap.get(edge.target)
    if (!src || !dst) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'BROKEN_EDGE',
        edgeId: edge.id,
        messageNb: `Kobling "${edge.id}" peker til en node som ikke finnes.`,
        messageEn: `Connection "${edge.id}" references a missing node.`,
      })
      continue
    }
    const srcPin = findPin(src, edge.sourceHandle, ctx.pinCtx)
    const dstPin = findPin(dst, edge.targetHandle, ctx.pinCtx)
    if (!srcPin || !dstPin) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'MISSING_PIN',
        edgeId: edge.id,
        nodeId: dst.id,
        messageNb: `Kobling "${edge.id}" bruker en ugyldig pinne.`,
        messageEn: `Connection "${edge.id}" references an invalid pin.`,
      })
      continue
    }
    if (!arePinTypesCompatible(srcPin.type, dstPin.type)) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'PIN_TYPE_MISMATCH',
        edgeId: edge.id,
        nodeId: dst.id,
        messageNb: `Ukompatible pin-typer (${srcPin.type} → ${dstPin.type}) til "${dst.label || dst.id}".`,
        messageEn: `Incompatible pin types (${srcPin.type} → ${dstPin.type}) on "${dst.label || dst.id}".`,
      })
    }
  }
}

function computeSourceMap(
  yamlText: string,
  astPathsByNodeId: Map<string, PathSegment[][]>
): Record<string, SourceLineRange> {
  const lineCounter = new LineCounter()
  const doc = parseDocument(yamlText, { lineCounter })
  const sourceMap: Record<string, SourceLineRange> = {}

  for (const [nodeId, paths] of astPathsByNodeId.entries()) {
    let minLine = Number.POSITIVE_INFINITY
    let maxLine = 0
    for (const segments of paths) {
      const astNode = doc.getIn(segments, true)
      if (isNode(astNode) && astNode.range) {
        const startPos = lineCounter.linePos(astNode.range[0])
        const endPos = lineCounter.linePos(Math.max(astNode.range[0], astNode.range[1] - 1))
        minLine = Math.min(minLine, startPos.line)
        maxLine = Math.max(maxLine, endPos.line)
      }
    }
    if (Number.isFinite(minLine) && maxLine > 0) {
      sourceMap[nodeId] = { startLine: minLine, endLine: maxLine }
    }
  }

  return sourceMap
}

export function compileVanaheimGraph(graph: VanaheimGraph): CompiledGraphResult {
  const pinCtx: NodePinContext = {
    variables: graph.variables,
    macros: graph.macros ?? [],
  }
  const scope = createScope(graph.nodes, graph.edges)
  const ctx: CompileContext = {
    graph,
    pinCtx,
    scope,
    diagnostics: [],
    nodeYamlById: {},
    astPathsByNodeId: new Map(),
    macroCallStack: new Set(),
  }

  validateEdges(ctx)

  const activeTriggers = graph.nodes.filter((node) => {
    if (node.disabled) return false
    const def = getNodeDefinition(node.type)
    return def?.category === 'trigger' || (node.type === 'raw.yaml' && node.config.role === 'trigger')
  })

  const triggers: Record<string, unknown>[] = []
  let actions: Record<string, unknown>[] = []

  if (activeTriggers.length === 0) {
    ctx.diagnostics.push({
      severity: 'warning',
      code: 'NO_TRIGGERS',
      messageNb: 'Grafen har ingen aktive triggere ennå.',
      messageEn: 'The graph has no active triggers yet.',
    })
  } else {
    type TriggerEntry = {
      node: VanaheimNode
      trgId: string
      handleId: string
      extraConditions?: Record<string, unknown>[]
      buildObj: (withId: boolean) => Record<string, unknown>
    }

    const entries: TriggerEntry[] = []
    const promotedWaitIds = new Set<string>()
    const NON_LINEAR_SPINE_TYPES = new Set([
      'flow.branch',
      'flow.switch',
      'flow.repeat',
      'flow.parallel',
      'flow.sequence',
      'flow.wait_for_trigger',
      'macro.call',
      'action.stop',
      'var.set',
    ])

    const collectPromotedTimeWaits = (startTargetId: string | null) => {
      const visited = new Set<string>()
      let curId = startTargetId
      while (curId && !visited.has(curId)) {
        visited.add(curId)
        const cur = ctx.scope.nodeMap.get(curId)
        if (!cur || cur.disabled) break
        if (NON_LINEAR_SPINE_TYPES.has(cur.type)) break
        if (cur.type === 'action.call_service' && String(cur.config.responseVariable ?? '').trim()) break

        if (cur.type === 'flow.wait_until_time') {
          const timeout = String(cur.config.timeout ?? '').trim()
          const nextAfterWait = getNextExecNodeId(ctx, cur.id, 'exec_out')
          if (timeout || cur.yamlOverride?.enabled || !nextAfterWait) break
          if (!promotedWaitIds.has(cur.id)) {
            promotedWaitIds.add(cur.id)
            const waitSafeId = cur.id.replace(/[^a-z0-9_]/gi, '_')
            const waitTrgId = `trg_wait_${waitSafeId}`
            const at = normalizeTimeString(cur.config.at, '21:00:00')
            const waitTrgObj = { trigger: 'time', at, id: waitTrgId }
            recordNodeYaml(ctx, cur, 'trigger', formatYaml(waitTrgObj), 'mapping')
            ctx.diagnostics.push({
              severity: 'info',
              code: 'PROMOTED_WAIT_UNTIL_TIME',
              nodeId: cur.id,
              messageNb: `"${cur.label || cur.id}" (${at}) ble automatisk kompilert til en egen HA-tidstrigger slik at den tåler HA-omstart og ny deploy.`,
              messageEn: `"${cur.label || cur.id}" (${at}) was automatically compiled to an independent HA time trigger so it survives HA restarts and reloads.`,
            })
            entries.push({
              node: cur,
              trgId: waitTrgId,
              handleId: 'exec_out',
              buildObj: () => waitTrgObj,
            })
          }
          curId = nextAfterWait
          continue
        }

        curId = getNextExecNodeId(ctx, cur.id, 'exec_out')
      }
    }

    for (const t of activeTriggers) {
      const safeId = t.id.replace(/[^a-z0-9_]/gi, '_')
      if (t.type === 'trigger.schedule') {
        const startAt = normalizeTimeString(t.config.startAt, '19:00:00')
        const endAt = normalizeTimeString(t.config.endAt, '07:00:00')
        const weekdays = normalizeWeekdays(t.config.weekdays)
        const weekdayCond = weekdays.length < 7 ? [{ condition: 'time', weekday: weekdays }] : undefined
        const startId = `trg_${safeId}_start`
        const endId = `trg_${safeId}_end`
        const generatedPair = [
          { trigger: 'time', at: startAt, id: startId },
          { trigger: 'time', at: endAt, id: endId },
        ]
        const override = recordNodeYaml(ctx, t, 'trigger', formatYaml(generatedPair), 'mapping_or_list')
        const effectivePair = override.overriddenValue
          ? Array.isArray(override.overriddenValue)
            ? (override.overriddenValue as Record<string, unknown>[])
            : [override.overriddenValue as Record<string, unknown>]
          : generatedPair

        entries.push({
          node: t,
          trgId: startId,
          handleId: 'start_out',
          extraConditions: weekdayCond,
          buildObj: () => ({ ...(effectivePair[0] ?? generatedPair[0]), id: startId }),
        })
        entries.push({
          node: t,
          trgId: endId,
          handleId: 'end_out',
          extraConditions: weekdayCond,
          buildObj: () => ({ ...(effectivePair[1] ?? generatedPair[1]), id: endId }),
        })
        if (!weekdayCond && !t.yamlOverride?.enabled) {
          collectPromotedTimeWaits(getNextExecNodeId(ctx, t.id, 'start_out'))
          collectPromotedTimeWaits(getNextExecNodeId(ctx, t.id, 'end_out'))
        }
      } else if (
        t.type === 'trigger.numeric_state' &&
        !t.yamlOverride?.enabled &&
        (t.config.evalMode === 'crossing_and_start' || t.config.evalMode === 'always_enforce')
      ) {
        const evalMode = String(t.config.evalMode)
        const entityId = String(t.config.entity_id ?? '').trim()
        const attr = String(t.config.attribute ?? '').trim()
        const aboveRaw = String(t.config.above ?? '').trim()
        const belowRaw = String(t.config.below ?? '').trim()
        const forDur = String(t.config.forDuration ?? '').trim()

        if (!entityId) {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'MISSING_ENTITY',
            nodeId: t.id,
            messageNb: `Numerisk trigger "${t.label || t.id}" mangler entity_id.`,
            messageEn: `Numeric trigger "${t.label || t.id}" is missing an entity_id.`,
          })
        }
        if (!aboveRaw && !belowRaw) {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'MISSING_THRESHOLD',
            nodeId: t.id,
            messageNb: `Numerisk trigger "${t.label || t.id}" må ha enten "over" eller "under".`,
            messageEn: `Numeric trigger "${t.label || t.id}" requires either "above" or "below".`,
          })
        }

        const effectiveEntity = entityId || 'sensor.example'
        const numCond: Record<string, unknown> = { condition: 'numeric_state', entity_id: effectiveEntity }
        if (attr) numCond.attribute = attr
        if (aboveRaw) numCond.above = Number.isFinite(Number(aboveRaw)) ? Number(aboveRaw) : aboveRaw
        if (belowRaw) numCond.below = Number.isFinite(Number(belowRaw)) ? Number(belowRaw) : belowRaw
        const condList = aboveRaw || belowRaw ? [numCond] : undefined

        const mainId = `trg_${safeId}`
        const startId = `trg_${safeId}_ha_start`
        const startTrg: Record<string, unknown> = { trigger: 'homeassistant', event: 'start', id: startId }

        if (evalMode === 'always_enforce') {
          const stateTrg: Record<string, unknown> = {
            trigger: 'state',
            entity_id: effectiveEntity,
            id: mainId,
          }
          if (attr) stateTrg.attribute = attr
          if (forDur) stateTrg.for = forDur
          recordNodeYaml(ctx, t, 'trigger', formatYaml([stateTrg, startTrg]), 'mapping_or_list')
          entries.push({
            node: t,
            trgId: mainId,
            handleId: 'exec_out',
            extraConditions: condList,
            buildObj: () => stateTrg,
          })
          entries.push({
            node: t,
            trgId: startId,
            handleId: 'exec_out',
            extraConditions: condList,
            buildObj: () => startTrg,
          })
        } else {
          // crossing_and_start: native threshold crossing + HA startup catch-up
          const numTrg: Record<string, unknown> = {
            trigger: 'numeric_state',
            entity_id: effectiveEntity,
            id: mainId,
          }
          if (attr) numTrg.attribute = attr
          if (aboveRaw) numTrg.above = Number.isFinite(Number(aboveRaw)) ? Number(aboveRaw) : aboveRaw
          if (belowRaw) numTrg.below = Number.isFinite(Number(belowRaw)) ? Number(belowRaw) : belowRaw
          if (forDur) numTrg.for = forDur
          recordNodeYaml(ctx, t, 'trigger', formatYaml([numTrg, startTrg]), 'mapping_or_list')
          entries.push({
            node: t,
            trgId: mainId,
            handleId: 'exec_out',
            buildObj: () => numTrg,
          })
          entries.push({
            node: t,
            trgId: startId,
            handleId: 'exec_out',
            extraConditions: condList,
            buildObj: () => startTrg,
          })
        }
      } else {
        const trgId = `trg_${safeId}`
        entries.push({
          node: t,
          trgId,
          handleId: 'exec_out',
          buildObj: (withId) => buildTriggerObject(ctx, t, withId ? trgId : undefined),
        })
        if (t.type === 'trigger.time' && !t.yamlOverride?.enabled) {
          collectPromotedTimeWaits(getNextExecNodeId(ctx, t.id, 'exec_out'))
        }
      }
    }

    const targets = entries.map((e) => getNextExecNodeId(ctx, e.node.id, e.handleId))
    const uniqueConnectedTargets = new Set(targets.filter((t): t is string => Boolean(t)))
    const hasScheduleOrFilter =
      entries.some((e) => e.node.type === 'trigger.schedule' || Boolean(e.extraConditions)) ||
      promotedWaitIds.size > 0
    const needsChoose = (entries.length > 1 && uniqueConnectedTargets.size > 1) || hasScheduleOrFilter

    if (needsChoose) {
      const chooseBranches: Record<string, unknown>[] = []
      entries.forEach((entry, idx) => {
        const trgObj = entry.buildObj(true)
        triggers.push(trgObj)
        recordPath(ctx, entry.node.id, ['triggers', idx])

        const targetId = getNextExecNodeId(ctx, entry.node.id, entry.handleId)
        const branchIdx = chooseBranches.length
        const seq = compileExecChain(
          ctx,
          targetId,
          ['actions', 0, 'choose', branchIdx, 'sequence'],
          new Set(),
          promotedWaitIds
        )
        if (seq.length > 0) {
          chooseBranches.push({
            conditions: [{ condition: 'trigger', id: entry.trgId }, ...(entry.extraConditions ?? [])],
            sequence: seq,
          })
        }
      })
      if (chooseBranches.length > 0) {
        actions = [{ choose: chooseBranches }]
      }
    } else {
      entries.forEach((entry, idx) => {
        const trgObj = entry.buildObj(false)
        triggers.push(trgObj)
        recordPath(ctx, entry.node.id, ['triggers', idx])
      })
      const sharedTarget = targets.find((t): t is string => Boolean(t)) ?? null
      actions = compileExecChain(ctx, sharedTarget, ['actions'], new Set(), promotedWaitIds)
    }
  }

  buildPerNodeYamlForRemainingNodes(ctx)

  const automationObject: Record<string, unknown> = {
    alias: graph.automation.alias || graph.name,
  }
  if (graph.automation.description?.trim()) {
    automationObject.description = graph.automation.description.trim()
  }

  // Emit graph-level HA variables if defined
  if (graph.variables.length > 0) {
    const varsObj: Record<string, unknown> = {}
    for (const v of graph.variables) {
      if (!VALID_VAR_RE.test(v.name)) {
        ctx.diagnostics.push({
          severity: 'error',
          code: 'INVALID_VARIABLE',
          messageNb: `Ugyldig graf-variabelnavn "${v.name}". Bruk kun bokstaver, tall og understrek.`,
          messageEn: `Invalid graph variable name "${v.name}". Use letters, digits, and underscores only.`,
        })
        continue
      }
      varsObj[v.name] = literalToYamlValue(String(v.initialValue ?? ''), v.type)
    }
    if (Object.keys(varsObj).length > 0) {
      automationObject.variables = varsObj
    }
  }

  automationObject.triggers = triggers
  automationObject.conditions = []
  automationObject.actions = actions
  automationObject.mode = graph.automation.mode
  if (
    (graph.automation.mode === 'queued' || graph.automation.mode === 'parallel') &&
    graph.automation.max
  ) {
    automationObject.max = graph.automation.max
  }

  const yaml = formatYaml(automationObject)
  const sourceMap = computeSourceMap(yaml, ctx.astPathsByNodeId)
  const tracePathToNodeId: Record<string, string> = {}
  for (const [nodeId, paths] of ctx.astPathsByNodeId.entries()) {
    for (const segments of paths) {
      if (segments.length === 0) continue
      const normalized = segments.map((seg, idx) => {
        if (idx === 0 && seg === 'triggers') return 'trigger'
        if (idx === 0 && seg === 'actions') return 'action'
        return String(seg)
      })
      tracePathToNodeId[normalized.join('/')] = nodeId
    }
  }
  const hasErrors = ctx.diagnostics.some((d) => d.severity === 'error')

  return {
    yaml,
    automationObject,
    nodeYamlById: ctx.nodeYamlById,
    sourceMap,
    tracePathToNodeId,
    diagnostics: ctx.diagnostics,
    hasErrors,
  }
}
