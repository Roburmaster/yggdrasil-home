import { LineCounter, isNode, parseDocument, stringify } from 'yaml'
import { arePinTypesCompatible, findPin, getNodeDefinition } from '../nodes/registry'
import type {
  CompiledGraphResult,
  DiagnosticItem,
  NodeYamlResult,
  SourceLineRange,
  VanaheimEdge,
  VanaheimGraph,
  VanaheimNode,
} from '../types/graph'

type PathSegment = string | number

interface CompileContext {
  graph: VanaheimGraph
  nodeMap: Map<string, VanaheimNode>
  incomingByNodePin: Map<string, VanaheimEdge[]>
  outgoingByNodePin: Map<string, VanaheimEdge[]>
  diagnostics: DiagnosticItem[]
  nodeYamlById: Record<string, NodeYamlResult>
  astPathsByNodeId: Map<string, PathSegment[][]>
}

const YAML_STRINGIFY_OPTS = {
  indent: 2,
  lineWidth: 100,
  singleQuote: false,
}

function pinKey(nodeId: string, handleId: string): string {
  return `${nodeId}::${handleId}`
}

function recordPath(ctx: CompileContext, nodeId: string, path: PathSegment[]) {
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
  const incoming = ctx.incomingByNodePin.get(pinKey(node.id, handleId))
  if (!incoming || incoming.length === 0) return null
  const edge = incoming[0]
  const sourceNode = ctx.nodeMap.get(edge.source)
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

    if (node.type === 'trigger.state') {
      if (handleId === 'entity_id') {
        return { jinja: 'trigger.entity_id', isStatic: false }
      }
      return { jinja: 'trigger.to_state.state', isStatic: false }
    }

    if (node.type === 'trigger.numeric_state') {
      return { jinja: '(trigger.to_state.state | float(0))', isStatic: false }
    }

    if (node.type === 'trigger.event') {
      return { jinja: 'trigger.event.data', isStatic: false }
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

    if (node.type === 'data.logic') {
      const op = String(cfg.operator ?? 'and')
      const inA = resolveDataInput(ctx, node, 'a', visiting)
      const exprA = inA ? inA.jinja : 'false'
      if (op === 'not') {
        return { jinja: `(not (${exprA}))`, isStatic: false }
      }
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
    const at = String(cfg.at ?? '').trim()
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

  if (triggerId) {
    base.id = triggerId
  }

  const generatedYaml = formatYaml(base)
  if (node.yamlOverride?.enabled) {
    const parsed = validateYamlFragment(node.yamlOverride.raw, 'mapping')
    if (parsed.ok) {
      const overridden = { ...(parsed.value as Record<string, unknown>) }
      if (triggerId && !overridden.id) overridden.id = triggerId
      ctx.nodeYamlById[node.id] = {
        nodeId: node.id,
        section: 'trigger',
        generatedYaml,
        effectiveYaml: formatYaml(overridden),
        isOverridden: true,
      }
      return overridden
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
      section: 'trigger',
      generatedYaml,
      effectiveYaml: node.yamlOverride.raw,
      isOverridden: true,
      overrideError: parsed.error,
    }
    return base
  }

  ctx.nodeYamlById[node.id] = {
    nodeId: node.id,
    section: 'trigger',
    generatedYaml,
    effectiveYaml: generatedYaml,
    isOverridden: false,
  }
  return base
}

function getNextExecNodeId(ctx: CompileContext, nodeId: string, handleId: string): string | null {
  const edges = ctx.outgoingByNodePin.get(pinKey(nodeId, handleId))
  if (!edges || edges.length === 0) return null
  return edges[0].target
}

function buildActionObject(ctx: CompileContext, node: VanaheimNode): {
  actions: Record<string, unknown>[]
  generatedYaml: string
  overrideError?: string
} {
  const cfg = node.config
  let generated: Record<string, unknown>[] = []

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
    if (entityId) {
      step.target = { entity_id: entityId }
    }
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
    generated = [step]
  } else if (node.type === 'action.delay') {
    const durInput = resolveDataInput(ctx, node, 'duration_in', new Set())
    const durValue = durInput
      ? durInput.isStatic
        ? String(durInput.staticValue ?? '00:00:10')
        : `{{ ${durInput.jinja} }}`
      : String(cfg.duration ?? '00:00:30').trim() || '00:00:30'
    generated = [{ delay: durValue }]
  } else if (node.type === 'raw.yaml') {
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

  if (node.yamlOverride?.enabled) {
    const parsed = validateYamlFragment(node.yamlOverride.raw, 'mapping_or_list')
    if (parsed.ok) {
      const actions = Array.isArray(parsed.value)
        ? (parsed.value as Record<string, unknown>[])
        : [parsed.value as Record<string, unknown>]
      ctx.nodeYamlById[node.id] = {
        nodeId: node.id,
        section: 'action',
        generatedYaml,
        effectiveYaml: formatYaml(actions.length === 1 ? actions[0] : actions),
        isOverridden: true,
      }
      return { actions, generatedYaml }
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
      section: 'action',
      generatedYaml,
      effectiveYaml: node.yamlOverride.raw,
      isOverridden: true,
      overrideError: parsed.error,
    }
    return { actions: generated, generatedYaml, overrideError: parsed.error }
  }

  ctx.nodeYamlById[node.id] = {
    nodeId: node.id,
    section: node.type === 'raw.yaml' ? 'raw' : 'action',
    generatedYaml,
    effectiveYaml: generatedYaml,
    isOverridden: false,
  }
  return { actions: generated, generatedYaml }
}

function compileExecChain(
  ctx: CompileContext,
  startNodeId: string | null,
  basePath: PathSegment[],
  activePath: Set<string>
): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = []
  let currentId = startNodeId

  while (currentId) {
    if (activePath.has(currentId)) {
      ctx.diagnostics.push({
        severity: 'error',
        code: 'EXEC_CYCLE',
        nodeId: currentId,
        messageNb: `Ulovlig løkke (sykel) i kjøreflyten på node "${currentId}". Bruk en eksplisitt loop-node i stedet.`,
        messageEn: `Illegal execution cycle detected at node "${currentId}". Use an explicit loop node instead.`,
      })
      break
    }

    const node = ctx.nodeMap.get(currentId)
    if (!node) break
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

    if (node.type === 'flow.branch') {
      const condInput = resolveDataInput(ctx, node, 'condition', new Set())
      const incomingCond = ctx.incomingByNodePin.get(pinKey(node.id, 'condition'))
      const sourceRawCond =
        incomingCond && incomingCond.length > 0 ? ctx.nodeMap.get(incomingCond[0].source) : undefined

      let ifList: Record<string, unknown>[]
      if (sourceRawCond && sourceRawCond.type === 'raw.yaml' && sourceRawCond.config.role === 'condition') {
        const rawParsed = validateYamlFragment(
          sourceRawCond.yamlOverride?.enabled ? sourceRawCond.yamlOverride.raw : String(sourceRawCond.config.raw ?? ''),
          'mapping'
        )
        ifList = rawParsed.ok
          ? [rawParsed.value as Record<string, unknown>]
          : [{ condition: 'template', value_template: '{{ false }}' }]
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
      const thenSteps = compileExecChain(
        ctx,
        getNextExecNodeId(ctx, node.id, 'true_out'),
        [...branchPath, 'then'],
        nextActive
      )
      const elseSteps = compileExecChain(
        ctx,
        getNextExecNodeId(ctx, node.id, 'false_out'),
        [...branchPath, 'else'],
        nextActive
      )

      const branchObj: Record<string, unknown> = { if: ifList, then: thenSteps }
      if (elseSteps.length > 0) branchObj.else = elseSteps

      const generatedYaml = formatYaml(branchObj)
      let finalObj = branchObj
      if (node.yamlOverride?.enabled) {
        const parsed = validateYamlFragment(node.yamlOverride.raw, 'mapping')
        if (parsed.ok) {
          finalObj = parsed.value as Record<string, unknown>
          ctx.nodeYamlById[node.id] = {
            nodeId: node.id,
            section: 'action',
            generatedYaml,
            effectiveYaml: formatYaml(finalObj),
            isOverridden: true,
          }
        } else {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'INVALID_YAML_OVERRIDE',
            nodeId: node.id,
            messageNb: `Ugyldig YAML-overstyring på "${node.label || node.id}": ${parsed.error}`,
            messageEn: `Invalid YAML override on "${node.label || node.id}": ${parsed.error}`,
          })
          ctx.nodeYamlById[node.id] = {
            nodeId: node.id,
            section: 'action',
            generatedYaml,
            effectiveYaml: node.yamlOverride.raw,
            isOverridden: true,
            overrideError: parsed.error,
          }
        }
      } else {
        ctx.nodeYamlById[node.id] = {
          nodeId: node.id,
          section: 'action',
          generatedYaml,
          effectiveYaml: generatedYaml,
          isOverridden: false,
        }
      }

      result.push(finalObj)
      recordPath(ctx, node.id, branchPath)
      break
    }

    if (node.type === 'flow.sequence') {
      const count = Math.max(2, Math.min(5, Math.round(Number(node.config.stepCount ?? 2))))
      const startIndex = result.length
      const allSteps: Record<string, unknown>[] = []
      const branchPaths = new Map<string, PathSegment[][]>()

      for (let i = 0; i < count; i++) {
        const subCtx: CompileContext = {
          ...ctx,
          astPathsByNodeId: new Map(),
        }
        const sub = compileExecChain(
          subCtx,
          getNextExecNodeId(ctx, node.id, `then_${i}`),
          [],
          nextActive
        )
        const baseOffset = startIndex + allSteps.length
        for (const [subNodeId, paths] of subCtx.astPathsByNodeId.entries()) {
          const shifted = paths.map((p) => {
            if (p.length > 0 && typeof p[0] === 'number') {
              return [...basePath, baseOffset + p[0], ...p.slice(1)]
            }
            return [...basePath, baseOffset, ...p]
          })
          branchPaths.set(subNodeId, [...(branchPaths.get(subNodeId) ?? []), ...shifted])
        }
        allSteps.push(...sub)
      }

      const generatedYaml = formatYaml(allSteps)
      if (node.yamlOverride?.enabled) {
        const parsed = validateYamlFragment(node.yamlOverride.raw, 'mapping_or_list')
        if (parsed.ok) {
          const overridden = Array.isArray(parsed.value)
            ? (parsed.value as Record<string, unknown>[])
            : [parsed.value as Record<string, unknown>]
          ctx.nodeYamlById[node.id] = {
            nodeId: node.id,
            section: 'action',
            generatedYaml,
            effectiveYaml: formatYaml(overridden),
            isOverridden: true,
          }
          for (const step of overridden) {
            recordPath(ctx, node.id, [...basePath, result.length])
            result.push(step)
          }
          break
        } else {
          ctx.diagnostics.push({
            severity: 'error',
            code: 'INVALID_YAML_OVERRIDE',
            nodeId: node.id,
            messageNb: `Ugyldig YAML-overstyring på "${node.label || node.id}": ${parsed.error}`,
            messageEn: `Invalid YAML override on "${node.label || node.id}": ${parsed.error}`,
          })
          ctx.nodeYamlById[node.id] = {
            nodeId: node.id,
            section: 'action',
            generatedYaml,
            effectiveYaml: node.yamlOverride.raw,
            isOverridden: true,
            overrideError: parsed.error,
          }
        }
      } else {
        ctx.nodeYamlById[node.id] = {
          nodeId: node.id,
          section: 'action',
          generatedYaml,
          effectiveYaml: generatedYaml,
          isOverridden: false,
        }
      }

      for (const [subNodeId, paths] of branchPaths.entries()) {
        for (const p of paths) recordPath(ctx, subNodeId, p)
      }
      result.push(...allSteps)
      if (allSteps.length > 0) {
        recordPath(ctx, node.id, [...basePath, startIndex])
      }
      break
    }

    const built = buildActionObject(ctx, node)
    for (const step of built.actions) {
      recordPath(ctx, node.id, [...basePath, result.length])
      result.push(step)
    }

    currentId = getNextExecNodeId(ctx, node.id, 'exec_out')
    activePath = nextActive
  }

  return result
}

function buildPerNodeYamlForRemainingNodes(ctx: CompileContext) {
  for (const node of ctx.graph.nodes) {
    if (ctx.nodeYamlById[node.id]) continue
    const def = getNodeDefinition(node.type)
    if (!def) continue

    if (def.category === 'trigger' || (node.type === 'raw.yaml' && node.config.role === 'trigger')) {
      buildTriggerObject(ctx, node)
      continue
    }

    if (def.category === 'action' || (node.type === 'raw.yaml' && node.config.role === 'action')) {
      buildActionObject(ctx, node)
      continue
    }

    if (node.type === 'flow.branch') {
      const condInput = resolveDataInput(ctx, node, 'condition', new Set())
      const preview = {
        if: [{ condition: 'template', value_template: `{{ ${condInput ? condInput.jinja : 'true'} }}` }],
        then: [],
      }
      const generatedYaml = formatYaml(preview)
      ctx.nodeYamlById[node.id] = {
        nodeId: node.id,
        section: 'action',
        generatedYaml,
        effectiveYaml: node.yamlOverride?.enabled ? node.yamlOverride.raw : generatedYaml,
        isOverridden: Boolean(node.yamlOverride?.enabled),
      }
      continue
    }

    if (node.type === 'flow.sequence') {
      const generatedYaml = formatYaml([])
      ctx.nodeYamlById[node.id] = {
        nodeId: node.id,
        section: 'action',
        generatedYaml,
        effectiveYaml: node.yamlOverride?.enabled ? node.yamlOverride.raw : generatedYaml,
        isOverridden: Boolean(node.yamlOverride?.enabled),
      }
      continue
    }

    if (node.type === 'raw.yaml' && node.config.role === 'condition') {
      const rawText = String(node.config.raw ?? '')
      const parsed = validateYamlFragment(rawText, 'mapping')
      const generatedYaml = parsed.ok ? formatYaml(parsed.value) : rawText
      const overrideEnabled = Boolean(node.yamlOverride?.enabled)
      let overrideError: string | undefined
      if (overrideEnabled) {
        const check = validateYamlFragment(node.yamlOverride!.raw, 'mapping')
        if (!check.ok) overrideError = check.error
      }
      ctx.nodeYamlById[node.id] = {
        nodeId: node.id,
        section: 'condition',
        generatedYaml,
        effectiveYaml: overrideEnabled ? node.yamlOverride!.raw : generatedYaml,
        isOverridden: overrideEnabled,
        overrideError,
      }
      continue
    }

    // Pure data / logic nodes
    const outPin = def.getPins(node.config).find((p) => p.direction === 'out')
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
    const generatedYaml = formatYaml(previewObj)
    let effectiveYaml = generatedYaml
    let overrideError: string | undefined
    if (node.yamlOverride?.enabled) {
      const check = validateYamlFragment(node.yamlOverride.raw, 'mapping')
      if (check.ok) {
        effectiveYaml = formatYaml(check.value)
      } else {
        overrideError = check.error
        effectiveYaml = node.yamlOverride.raw
        ctx.diagnostics.push({
          severity: 'error',
          code: 'INVALID_YAML_OVERRIDE',
          nodeId: node.id,
          messageNb: `Ugyldig YAML-overstyring på "${node.label || node.id}": ${check.error}`,
          messageEn: `Invalid YAML override on "${node.label || node.id}": ${check.error}`,
        })
      }
    }
    ctx.nodeYamlById[node.id] = {
      nodeId: node.id,
      section: isBool ? 'condition' : 'variable',
      generatedYaml,
      effectiveYaml,
      isOverridden: Boolean(node.yamlOverride?.enabled),
      overrideError,
    }
  }
}

function validateEdges(ctx: CompileContext) {
  for (const edge of ctx.graph.edges) {
    const src = ctx.nodeMap.get(edge.source)
    const dst = ctx.nodeMap.get(edge.target)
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
    const srcPin = findPin(src, edge.sourceHandle)
    const dstPin = findPin(dst, edge.targetHandle)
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
  const nodeMap = new Map<string, VanaheimNode>()
  const incomingByNodePin = new Map<string, VanaheimEdge[]>()
  const outgoingByNodePin = new Map<string, VanaheimEdge[]>()

  for (const node of graph.nodes) {
    nodeMap.set(node.id, node)
  }
  for (const edge of graph.edges) {
    const inK = pinKey(edge.target, edge.targetHandle)
    const outK = pinKey(edge.source, edge.sourceHandle)
    incomingByNodePin.set(inK, [...(incomingByNodePin.get(inK) ?? []), edge])
    outgoingByNodePin.set(outK, [...(outgoingByNodePin.get(outK) ?? []), edge])
  }

  const ctx: CompileContext = {
    graph,
    nodeMap,
    incomingByNodePin,
    outgoingByNodePin,
    diagnostics: [],
    nodeYamlById: {},
    astPathsByNodeId: new Map(),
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
    const targets = activeTriggers.map((t) => getNextExecNodeId(ctx, t.id, 'exec_out'))
    const uniqueConnectedTargets = new Set(targets.filter((t): t is string => Boolean(t)))
    const needsChoose = activeTriggers.length > 1 && uniqueConnectedTargets.size > 1

    if (needsChoose) {
      const chooseBranches: Record<string, unknown>[] = []
      activeTriggers.forEach((triggerNode, idx) => {
        const trgId = `trg_${triggerNode.id.replace(/[^a-z0-9_]/gi, '_')}`
        const trgObj = buildTriggerObject(ctx, triggerNode, trgId)
        triggers.push(trgObj)
        recordPath(ctx, triggerNode.id, ['triggers', idx])

        const targetId = getNextExecNodeId(ctx, triggerNode.id, 'exec_out')
        const branchIdx = chooseBranches.length
        const seq = compileExecChain(ctx, targetId, ['actions', 0, 'choose', branchIdx, 'sequence'], new Set())
        if (seq.length > 0) {
          chooseBranches.push({
            conditions: [{ condition: 'trigger', id: trgId }],
            sequence: seq,
          })
        }
      })
      if (chooseBranches.length > 0) {
        actions = [{ choose: chooseBranches }]
      }
    } else {
      activeTriggers.forEach((triggerNode, idx) => {
        const trgObj = buildTriggerObject(ctx, triggerNode)
        triggers.push(trgObj)
        recordPath(ctx, triggerNode.id, ['triggers', idx])
      })
      const sharedTarget = targets.find((t): t is string => Boolean(t)) ?? null
      actions = compileExecChain(ctx, sharedTarget, ['actions'], new Set())
    }
  }

  // Generate per-node YAML previews for any pure/disconnected/disabled nodes as well
  buildPerNodeYamlForRemainingNodes(ctx)

  const automationObject: Record<string, unknown> = {
    alias: graph.automation.alias || graph.name,
  }
  if (graph.automation.description?.trim()) {
    automationObject.description = graph.automation.description.trim()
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
  const hasErrors = ctx.diagnostics.some((d) => d.severity === 'error')

  return {
    yaml,
    automationObject,
    nodeYamlById: ctx.nodeYamlById,
    sourceMap,
    diagnostics: ctx.diagnostics,
    hasErrors,
  }
}
