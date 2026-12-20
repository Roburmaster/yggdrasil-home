import type { HAEntityState } from '../../types/ha'
import { getNodeDefinition, normalizeSwitchCases } from '../nodes/registry'
import type { VanaheimEdge, VanaheimGraph, VanaheimMacro, VanaheimNode } from '../types/graph'

export interface SimulationOptions {
  triggerNodeId?: string
  states: Record<string, HAEntityState>
  entityOverrides: Record<string, string>
  waitOutcome: 'triggered' | 'timeout'
  simulateServiceError?: boolean
  maxSteps?: number
}

export interface SimulationStep {
  stepIndex: number
  nodeId: string
  nodeType: string
  nodeLabel: string
  incomingEdgeId?: string
  status:
    | 'trigger'
    | 'branch'
    | 'loop'
    | 'wait'
    | 'variable'
    | 'service'
    | 'macro'
    | 'delay'
    | 'stopped'
    | 'error'
  virtualTimeSec: number
  detailNb: string
  detailEn: string
  evaluatedValues: Record<string, unknown>
  variablesSnapshot: Record<string, unknown>
  serviceCall?: {
    action: string
    target?: string
    data?: Record<string, unknown>
    continueOnError?: boolean
  }
}

export interface SimulationResult {
  steps: SimulationStep[]
  visitedNodeIds: string[]
  visitedEdgeIds: string[]
  nodeValuesById: Record<string, Record<string, unknown>>
  finalVariables: Record<string, unknown>
  totalVirtualTimeSec: number
  stoppedWithError: boolean
  truncated: boolean
}

const MAX_MACRO_DEPTH = 8
const MAX_LOOP_ITERATIONS = 50

export function parseDurationToSeconds(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw)
  const text = String(raw ?? '').trim()
  if (!text) return 0
  if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Number(text))
  const parts = text.split(':').map((p) => Number(p))
  if (parts.some((n) => !Number.isFinite(n))) return 0
  if (parts.length === 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2])
  if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1])
  return 0
}

export function formatVirtualClock(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (h > 0) {
    return `+${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function pinKey(nodeId: string, handleId: string): string {
  return `${nodeId}::${handleId}`
}

function parseLiteral(raw: unknown, valueType: string): unknown {
  const text = String(raw ?? '')
  if (valueType === 'number') {
    const n = Number(text)
    return Number.isFinite(n) ? n : 0
  }
  if (valueType === 'boolean') {
    return text === 'true' || text === 'on' || text === '1'
  }
  return text
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const s = String(value ?? '').trim().toLowerCase()
  return s === 'true' || s === 'on' || s === '1' || s === 'yes'
}

interface ScopeData {
  nodes: VanaheimNode[]
  edges: VanaheimEdge[]
  nodeMap: Map<string, VanaheimNode>
  incoming: Map<string, VanaheimEdge[]>
  outgoing: Map<string, VanaheimEdge[]>
  macro?: VanaheimMacro
  macroParams?: Record<string, unknown>
}

function buildScope(
  nodes: VanaheimNode[],
  edges: VanaheimEdge[],
  macro?: VanaheimMacro,
  macroParams?: Record<string, unknown>
): ScopeData {
  const nodeMap = new Map<string, VanaheimNode>()
  const incoming = new Map<string, VanaheimEdge[]>()
  const outgoing = new Map<string, VanaheimEdge[]>()
  for (const n of nodes) nodeMap.set(n.id, n)
  for (const e of edges) {
    const inK = pinKey(e.target, e.targetHandle)
    const outK = pinKey(e.source, e.sourceHandle)
    incoming.set(inK, [...(incoming.get(inK) ?? []), e])
    outgoing.set(outK, [...(outgoing.get(outK) ?? []), e])
  }
  return { nodes, edges, nodeMap, incoming, outgoing, macro, macroParams }
}

interface RuntimeState {
  graph: VanaheimGraph
  options: SimulationOptions
  virtualEntities: Record<string, { state: string; attributes: Record<string, unknown> }>
  variables: Record<string, unknown>
  repeatContext: { index: number; item: unknown } | null
  triggerContext: { entityId: string; newState: string; numericValue: number; eventData: Record<string, unknown> }
  virtualTimeSec: number
  steps: SimulationStep[]
  visitedNodeIds: Set<string>
  visitedEdgeIds: Set<string>
  nodeValuesById: Record<string, Record<string, unknown>>
  stopped: boolean
  stoppedWithError: boolean
  truncated: boolean
  maxSteps: number
  macroDepth: number
}

function readEntityValue(rt: RuntimeState, entityId: string, attribute?: string): unknown {
  const id = entityId.trim()
  if (!id) return ''
  const override = rt.options.entityOverrides[id]
  const entry = rt.virtualEntities[id]
  if (attribute && attribute.trim()) {
    return entry?.attributes?.[attribute.trim()] ?? ''
  }
  if (override !== undefined && override !== '') return override
  return entry?.state ?? 'unknown'
}

function recordNodeValue(rt: RuntimeState, scope: ScopeData, nodeId: string, key: string, value: unknown) {
  if (scope.macro) return
  rt.nodeValuesById[nodeId] = { ...(rt.nodeValuesById[nodeId] ?? {}), [key]: value }
}

function evalInput(
  rt: RuntimeState,
  scope: ScopeData,
  node: VanaheimNode,
  handleId: string,
  visiting: Set<string>
): { connected: boolean; value: unknown } {
  const edges = scope.incoming.get(pinKey(node.id, handleId))
  if (!edges || edges.length === 0) return { connected: false, value: undefined }
  const edge = edges[0]
  if (!scope.macro) rt.visitedEdgeIds.add(edge.id)
  const src = scope.nodeMap.get(edge.source)
  if (!src || src.disabled) return { connected: false, value: undefined }
  if (!scope.macro) rt.visitedNodeIds.add(src.id)
  const value = evalDataNode(rt, scope, src, edge.sourceHandle, visiting)
  return { connected: true, value }
}

function evalDataNode(
  rt: RuntimeState,
  scope: ScopeData,
  node: VanaheimNode,
  handleId: string,
  visiting: Set<string>
): unknown {
  if (visiting.has(node.id)) return null
  visiting.add(node.id)
  try {
    const cfg = node.config

    if (node.type === 'macro.input') {
      return scope.macroParams?.[handleId] ?? ''
    }

    if (node.type === 'trigger.state') {
      const val = handleId === 'entity_id' ? rt.triggerContext.entityId : rt.triggerContext.newState
      recordNodeValue(rt, scope, node.id, handleId, val)
      return val
    }

    if (node.type === 'trigger.numeric_state') {
      recordNodeValue(rt, scope, node.id, 'value', rt.triggerContext.numericValue)
      return rt.triggerContext.numericValue
    }

    if (node.type === 'trigger.event') {
      return rt.triggerContext.eventData
    }

    if (node.type === 'trigger.virtual_button') {
      const val = String(cfg.buttonId ?? 'custom_button')
      recordNodeValue(rt, scope, node.id, 'button_id', val)
      return val
    }

    if (node.type === 'flow.repeat') {
      return handleId === 'item' ? rt.repeatContext?.item ?? null : rt.repeatContext?.index ?? 1
    }

    if (node.type === 'var.get' || node.type === 'var.set') {
      const varName = String(cfg.varName ?? '').trim()
      const val = rt.variables[varName]
      recordNodeValue(rt, scope, node.id, varName || 'value', val)
      return val
    }

    if (node.type === 'data.constant') {
      const val = parseLiteral(cfg.value, String(cfg.valueType ?? 'number'))
      recordNodeValue(rt, scope, node.id, 'value', val)
      return val
    }

    if (node.type === 'data.get_state') {
      const entIn = evalInput(rt, scope, node, 'entity_in', visiting)
      const entityId = entIn.connected ? String(entIn.value ?? '') : String(cfg.entity_id ?? '')
      const raw = readEntityValue(rt, entityId, String(cfg.attribute ?? ''))
      const val = cfg.asNumber ? toNumber(raw) : raw
      recordNodeValue(rt, scope, node.id, 'value', val)
      return val
    }

    if (node.type === 'data.compare') {
      const op = String(cfg.operator ?? '>')
      const inA = evalInput(rt, scope, node, 'a', visiting)
      const inB = evalInput(rt, scope, node, 'b', visiting)
      const valA = inA.connected ? inA.value : cfg.fallbackA ?? ''
      const valB = inB.connected ? inB.value : cfg.fallbackB ?? ''
      let res = false
      if (op === '==') res = String(valA) === String(valB) || (Number.isFinite(Number(valA)) && Number.isFinite(Number(valB)) && Number(valA) === Number(valB))
      else if (op === '!=') res = String(valA) !== String(valB)
      else if (op === '>') res = toNumber(valA) > toNumber(valB)
      else if (op === '>=') res = toNumber(valA) >= toNumber(valB)
      else if (op === '<') res = toNumber(valA) < toNumber(valB)
      else if (op === '<=') res = toNumber(valA) <= toNumber(valB)
      recordNodeValue(rt, scope, node.id, 'result', res)
      return res
    }

    if (node.type === 'data.time_condition') {
      const after = String(cfg.after ?? '').trim()
      const before = String(cfg.before ?? '').trim()
      const mockClock = rt.options.entityOverrides['clock.now']?.trim()
      const now = new Date()
      const curTime =
        mockClock ||
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
      let inWindow = true
      if (after && before) {
        inWindow = after <= before ? curTime >= after && curTime < before : curTime >= after || curTime < before
      } else if (after) {
        inWindow = curTime >= after
      } else if (before) {
        inWindow = curTime < before
      }
      recordNodeValue(rt, scope, node.id, 'result', inWindow)
      return inWindow
    }

    if (node.type === 'data.logic') {
      const op = String(cfg.operator ?? 'and')
      const a = toBool(evalInput(rt, scope, node, 'a', visiting).value)
      let res = false
      if (op === 'not') res = !a
      else {
        const b = toBool(evalInput(rt, scope, node, 'b', visiting).value)
        res = op === 'or' ? a || b : a && b
      }
      recordNodeValue(rt, scope, node.id, 'result', res)
      return res
    }

    if (node.type === 'data.time_condition') {
      const after = String(cfg.after ?? '').trim()
      const before = String(cfg.before ?? '').trim()
      const mockClock = rt.options.entityOverrides['clock.now']?.trim()
      const now = new Date()
      const curTime =
        mockClock ||
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
      let inWindow = true
      if (after && before) {
        inWindow = after <= before ? curTime >= after && curTime < before : curTime >= after || curTime < before
      } else if (after) {
        inWindow = curTime >= after
      } else if (before) {
        inWindow = curTime < before
      }
      recordNodeValue(rt, scope, node.id, 'result', inWindow)
      return inWindow
    }

    if (node.type === 'data.math') {
      const op = String(cfg.operator ?? 'add')
      const inA = evalInput(rt, scope, node, 'a', visiting)
      const inB = evalInput(rt, scope, node, 'b', visiting)
      const a = toNumber(inA.connected ? inA.value : cfg.fallbackA ?? 0)
      const b = toNumber(inB.connected ? inB.value : cfg.fallbackB ?? 1)
      let res = 0
      switch (op) {
        case 'sub': res = a - b; break
        case 'mul': res = a * b; break
        case 'div': res = b !== 0 ? a / b : a; break
        case 'round': {
          const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(b))))
          res = Math.round(a * factor) / factor
          break
        }
        case 'min': res = Math.min(a, b); break
        case 'max': res = Math.max(a, b); break
        default: res = a + b
      }
      recordNodeValue(rt, scope, node.id, 'result', res)
      return res
    }

    if (node.type === 'data.time_condition') {
      const after = String(cfg.after ?? '').trim()
      const before = String(cfg.before ?? '').trim()
      const mockClock = rt.options.entityOverrides['clock.now']?.trim()
      const now = new Date()
      const curTime =
        mockClock ||
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
      let inWindow = true
      if (after && before) {
        inWindow = after <= before ? curTime >= after && curTime < before : curTime >= after || curTime < before
      } else if (after) {
        inWindow = curTime >= after
      } else if (before) {
        inWindow = curTime < before
      }
      recordNodeValue(rt, scope, node.id, 'result', inWindow)
      return inWindow
    }

    return true
  } finally {
    visiting.delete(node.id)
  }
}

function getNextExec(scope: ScopeData, nodeId: string, handleId: string): { targetId: string; edgeId: string } | null {
  const edges = scope.outgoing.get(pinKey(nodeId, handleId))
  if (!edges || edges.length === 0) return null
  return { targetId: edges[0].target, edgeId: edges[0].id }
}

function pushStep(
  rt: RuntimeState,
  scope: ScopeData,
  node: VanaheimNode,
  step: Omit<SimulationStep, 'stepIndex' | 'nodeId' | 'nodeType' | 'nodeLabel' | 'virtualTimeSec' | 'variablesSnapshot'>
): boolean {
  if (rt.steps.length >= rt.maxSteps) {
    rt.truncated = true
    rt.stopped = true
    return false
  }
  const def = getNodeDefinition(node.type)
  const label = node.label?.trim() || def?.titleEn || node.type
  if (!scope.macro) {
    rt.visitedNodeIds.add(node.id)
    if (step.incomingEdgeId) rt.visitedEdgeIds.add(step.incomingEdgeId)
  }
  rt.steps.push({
    stepIndex: rt.steps.length,
    nodeId: scope.macro ? `${scope.macro.id}:${node.id}` : node.id,
    nodeType: node.type,
    nodeLabel: scope.macro ? `[${scope.macro.name}] ${label}` : label,
    virtualTimeSec: rt.virtualTimeSec,
    variablesSnapshot: { ...rt.variables },
    ...step,
  })
  return true
}

function executeChain(
  rt: RuntimeState,
  scope: ScopeData,
  start: { targetId: string; edgeId?: string } | null
) {
  let current = start

  while (current && !rt.stopped) {
    const node = scope.nodeMap.get(current.targetId)
    if (!node || node.type === 'macro.output') break
    if (node.disabled) break

    const incomingEdgeId = current.edgeId

    if (node.type === 'flow.branch') {
      const condIn = evalInput(rt, scope, node, 'condition', new Set())
      const passed = condIn.connected ? toBool(condIn.value) : node.config.fallbackCondition !== false
      recordNodeValue(rt, scope, node.id, 'condition', passed)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'branch',
          detailNb: `Betingelse evaluert til ${passed ? 'SANN → True-gren' : 'USANN → False-gren'}`,
          detailEn: `Condition evaluated to ${passed ? 'TRUE → True branch' : 'FALSE → False branch'}`,
          evaluatedValues: { condition: passed },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, passed ? 'true_out' : 'false_out')
      continue
    }

    if (node.type === 'flow.switch') {
      const valIn = evalInput(rt, scope, node, 'value', new Set())
      const value = valIn.connected ? valIn.value : String(node.config.fallbackValue ?? '')
      const cases = normalizeSwitchCases(node.config.cases)
      const matchedIdx = cases.findIndex((c) => String(c.matchValue).trim() === String(value).trim())
      recordNodeValue(rt, scope, node.id, 'value', value)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'branch',
          detailNb:
            matchedIdx >= 0
              ? `Switch traff "${cases[matchedIdx].label}" (verdi: ${String(value)})`
              : `Switch gikk til Standard (verdi: ${String(value)})`,
          detailEn:
            matchedIdx >= 0
              ? `Switch matched "${cases[matchedIdx].label}" (value: ${String(value)})`
              : `Switch fell through to Default (value: ${String(value)})`,
          evaluatedValues: { value, matchedCase: matchedIdx >= 0 ? cases[matchedIdx].label : 'default' },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, matchedIdx >= 0 ? `case_${matchedIdx}` : 'default_out')
      continue
    }

    if (node.type === 'flow.sequence') {
      const count = Math.max(2, Math.min(5, Math.round(Number(node.config.stepCount ?? 2))))
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'branch',
          detailNb: `Sekvens kjører ${count} steg etter hverandre`,
          detailEn: `Sequence running ${count} steps in order`,
          evaluatedValues: { steps: count },
        })
      ) {
        return
      }
      for (let i = 0; i < count && !rt.stopped; i++) {
        executeChain(rt, scope, getNextExec(scope, node.id, `then_${i}`))
      }
      break
    }

    if (node.type === 'flow.parallel') {
      const count = Math.max(2, Math.min(4, Math.round(Number(node.config.branchCount ?? 2))))
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'branch',
          detailNb: `Parallell kjøring av ${count} grener`,
          detailEn: `Parallel execution of ${count} branches`,
          evaluatedValues: { branches: count },
        })
      ) {
        return
      }
      const startTime = rt.virtualTimeSec
      let maxBranchEnd = startTime
      for (let i = 0; i < count && !rt.stopped; i++) {
        rt.virtualTimeSec = startTime
        executeChain(rt, scope, getNextExec(scope, node.id, `branch_${i}`))
        maxBranchEnd = Math.max(maxBranchEnd, rt.virtualTimeSec)
      }
      rt.virtualTimeSec = maxBranchEnd
      current = getNextExec(scope, node.id, 'after_out')
      continue
    }

    if (node.type === 'flow.repeat') {
      const mode = String(node.config.mode ?? 'count')
      const prevRepeat = rt.repeatContext

      if (mode === 'for_each') {
        const itemsIn = evalInput(rt, scope, node, 'items_in', new Set())
        let items: unknown[] = []
        if (itemsIn.connected && Array.isArray(itemsIn.value)) {
          items = itemsIn.value
        } else {
          try {
            const parsed = JSON.parse(String(node.config.itemsJson ?? '[]'))
            if (Array.isArray(parsed)) items = parsed
          } catch {
            items = []
          }
        }
        const safeCount = Math.min(items.length, MAX_LOOP_ITERATIONS)
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'loop',
            detailNb: `Repeat (for_each): ${safeCount} elementer`,
            detailEn: `Repeat (for_each): ${safeCount} items`,
            evaluatedValues: { count: safeCount },
          })
        ) {
          return
        }
        for (let i = 0; i < safeCount && !rt.stopped; i++) {
          rt.repeatContext = { index: i + 1, item: items[i] }
          executeChain(rt, scope, getNextExec(scope, node.id, 'loop_body'))
        }
      } else if (mode === 'while' || mode === 'until') {
        let iter = 0
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'loop',
            detailNb: `Repeat (${mode}) startet (maks ${MAX_LOOP_ITERATIONS} runder i simulator)`,
            detailEn: `Repeat (${mode}) started (capped at ${MAX_LOOP_ITERATIONS} iterations in simulator)`,
            evaluatedValues: { mode },
          })
        ) {
          return
        }
        while (iter < MAX_LOOP_ITERATIONS && !rt.stopped) {
          const cond = toBool(evalInput(rt, scope, node, 'condition', new Set()).value)
          if (mode === 'while' && !cond) break
          iter++
          rt.repeatContext = { index: iter, item: null }
          executeChain(rt, scope, getNextExec(scope, node.id, 'loop_body'))
          if (mode === 'until' && toBool(evalInput(rt, scope, node, 'condition', new Set()).value)) break
        }
      } else {
        const countIn = evalInput(rt, scope, node, 'count_in', new Set())
        const count = Math.max(
          0,
          Math.min(MAX_LOOP_ITERATIONS, Math.round(toNumber(countIn.connected ? countIn.value : node.config.count ?? 3)))
        )
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'loop',
            detailNb: `Repeat ×${count}`,
            detailEn: `Repeat ×${count}`,
            evaluatedValues: { count },
          })
        ) {
          return
        }
        for (let i = 0; i < count && !rt.stopped; i++) {
          rt.repeatContext = { index: i + 1, item: null }
          executeChain(rt, scope, getNextExec(scope, node.id, 'loop_body'))
        }
      }

      rt.repeatContext = prevRepeat
      current = getNextExec(scope, node.id, 'completed')
      continue
    }

    if (node.type === 'flow.wait_for_trigger') {
      const timeoutIn = evalInput(rt, scope, node, 'timeout_in', new Set())
      const timeoutSec = parseDurationToSeconds(timeoutIn.connected ? timeoutIn.value : node.config.timeout)
      const timedOut = rt.options.waitOutcome === 'timeout'
      const elapsed = timedOut ? timeoutSec || 60 : Math.min(timeoutSec || 30, 15)
      rt.virtualTimeSec += elapsed
      recordNodeValue(rt, scope, node.id, 'outcome', timedOut ? 'timeout' : 'triggered')

      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'wait',
          detailNb: timedOut
            ? `Ventetid utløpt (+${elapsed}s) → Tidsavbrudd-gren`
            : `Ventet trigger utløst (+${elapsed}s) → Utløst-gren`,
          detailEn: timedOut
            ? `Wait timed out (+${elapsed}s) → Timed Out branch`
            : `Wait trigger fired (+${elapsed}s) → Triggered branch`,
          evaluatedValues: { outcome: timedOut ? 'timeout' : 'triggered', waitedSec: elapsed },
        })
      ) {
        return
      }
      if (timedOut && node.config.continueOnTimeout === false) {
        rt.stopped = true
        break
      }
      current = getNextExec(scope, node.id, timedOut ? 'timeout_out' : 'triggered_out')
      continue
    }

    if (node.type === 'flow.wait_until_time') {
      const at = String(node.config.at ?? '21:00:00').trim() || '21:00:00'
      rt.virtualTimeSec += 3600
      recordNodeValue(rt, scope, node.id, 'until', at)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'wait',
          detailNb: `Ventet til klokkeslett ${at}`,
          detailEn: `Waited until ${at}`,
          evaluatedValues: { at },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'var.set') {
      const varName = String(node.config.varName ?? '').trim()
      const valIn = evalInput(rt, scope, node, 'value', new Set())
      const varDef = rt.graph.variables.find((v) => v.name === varName)
      const val = valIn.connected ? valIn.value : parseLiteral(node.config.fallbackValue, varDef?.type ?? 'string')
      if (varName) rt.variables[varName] = val
      recordNodeValue(rt, scope, node.id, varName || 'value', val)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'variable',
          detailNb: `Variabel ${varName || '?'} = ${JSON.stringify(val)}`,
          detailEn: `Variable ${varName || '?'} = ${JSON.stringify(val)}`,
          evaluatedValues: { [varName || 'value']: val },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'ha.helper_set') {
      const domain = String(node.config.helperDomain ?? 'input_boolean')
      const entIn = evalInput(rt, scope, node, 'entity_in', new Set())
      const valIn = evalInput(rt, scope, node, 'value_in', new Set())
      const entityId = String(entIn.connected ? entIn.value : node.config.entity_id ?? '').trim()
      const val = valIn.connected ? valIn.value : node.config.value ?? 'on'
      const nextState =
        domain === 'input_boolean' ? (toBool(val) ? 'on' : 'off') : String(val)
      if (entityId) {
        rt.virtualEntities[entityId] = {
          state: nextState,
          attributes: rt.virtualEntities[entityId]?.attributes ?? {},
        }
      }
      recordNodeValue(rt, scope, node.id, 'state', nextState)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'service',
          detailNb: `[Dry-Run] Oppdaterte ${entityId || domain} → ${nextState}`,
          detailEn: `[Dry-Run] Updated ${entityId || domain} → ${nextState}`,
          evaluatedValues: { entity_id: entityId, value: nextState },
          serviceCall: {
            action: `${domain}.set`,
            target: entityId || undefined,
            data: { value: nextState },
            continueOnError: node.config.continueOnError === true,
          },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'action.call_service') {
      const actionName = String(node.config.action ?? '').trim()
      const entIn = evalInput(rt, scope, node, 'entity_in', new Set())
      const dataIn = evalInput(rt, scope, node, 'data_in', new Set())
      const entityId = String(entIn.connected ? entIn.value : node.config.entity_id ?? '').trim()
      let dataObj: Record<string, unknown> = {}
      let invalidJsonError = ''
      if (dataIn.connected && dataIn.value && typeof dataIn.value === 'object') {
        dataObj = dataIn.value as Record<string, unknown>
      } else {
        const rawJson = String(node.config.dataJson ?? '{}').trim()
        if (rawJson) {
          try {
            const parsed = JSON.parse(rawJson)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) dataObj = parsed
            else invalidJsonError = 'JSON must be an object'
          } catch (e) {
            invalidJsonError = e instanceof Error ? e.message : 'Invalid JSON'
          }
        }
      }

      const continueOnError = node.config.continueOnError === true
      const hasLiveStateCatalog = Object.keys(rt.options.states).length > 0
      const unknownEntity =
        Boolean(entityId) &&
        hasLiveStateCatalog &&
        !rt.virtualEntities[entityId] &&
        !entityId.includes('{{')

      const realErrorNb = !actionName
        ? 'Mangler tjenestenavn (action) på denne noden'
        : invalidJsonError
          ? `Ugyldig JSON i tjenestedata (${invalidJsonError})`
          : unknownEntity
            ? `Ukjent entitet "${entityId}" finnes ikke i Home Assistant`
            : ''
      const realErrorEn = !actionName
        ? 'Missing service name (action) on this node'
        : invalidJsonError
          ? `Invalid JSON in service data (${invalidJsonError})`
          : unknownEntity
            ? `Unknown entity "${entityId}" does not exist in Home Assistant`
            : ''

      if (realErrorNb) {
        recordNodeValue(rt, scope, node.id, 'error', realErrorNb)
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'error',
            detailNb: `FEIL: ${realErrorNb}`,
            detailEn: `ERROR: ${realErrorEn}`,
            evaluatedValues: { action: actionName || '(empty)', target: entityId, error: realErrorEn },
            serviceCall: { action: actionName || '(missing)', target: entityId || undefined, data: dataObj, continueOnError },
          })
        ) {
          return
        }
        if (!continueOnError) {
          rt.stopped = true
          rt.stoppedWithError = true
          break
        }
      } else if (rt.options.simulateServiceError) {
        recordNodeValue(rt, scope, node.id, 'error', continueOnError ? 'continued' : 'failed')
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'error',
            detailNb: continueOnError
              ? `[Simulert feil — «Simuler tjenestefeil» er avkrysset] ${actionName} feilet, men continue_on_error: true fortsatte`
              : `[Simulert feil — «Simuler tjenestefeil» er avkrysset] ${actionName} feilet — automasjonen stoppet`,
            detailEn: continueOnError
              ? `[Simulated error — "Simulate service error" is checked] ${actionName} failed, but continue_on_error: true continued`
              : `[Simulated error — "Simulate service error" is checked] ${actionName} failed — automation stopped`,
            evaluatedValues: { action: actionName, continueOnError, simulatedErrorToggle: true },
            serviceCall: { action: actionName, target: entityId || undefined, data: dataObj, continueOnError },
          })
        ) {
          return
        }
        if (!continueOnError) {
          rt.stopped = true
          rt.stoppedWithError = true
          break
        }
      } else {
        recordNodeValue(rt, scope, node.id, 'action', actionName)
        if (
          !pushStep(rt, scope, node, {
            incomingEdgeId,
            status: 'service',
            detailNb: `[Dry-Run] ${actionName}${entityId ? ` → ${entityId}` : ''}`,
            detailEn: `[Dry-Run] ${actionName}${entityId ? ` → ${entityId}` : ''}`,
            evaluatedValues: { action: actionName, target: entityId, data: dataObj },
            serviceCall: { action: actionName, target: entityId || undefined, data: dataObj, continueOnError },
          })
        ) {
          return
        }
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'action.delay') {
      const durIn = evalInput(rt, scope, node, 'duration_in', new Set())
      const rawDur = durIn.connected ? durIn.value : node.config.duration ?? '00:00:30'
      const sec = parseDurationToSeconds(rawDur)
      rt.virtualTimeSec += sec
      recordNodeValue(rt, scope, node.id, 'delay', `${sec}s`)
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'delay',
          detailNb: `Forsinkelse +${sec}s (virtuell klokke ${formatVirtualClock(rt.virtualTimeSec)})`,
          detailEn: `Delay +${sec}s (virtual clock ${formatVirtualClock(rt.virtualTimeSec)})`,
          evaluatedValues: { seconds: sec },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'action.stop') {
      const reason = String(node.config.reason ?? 'Stopped')
      const isError = node.config.isError === true
      rt.stopped = true
      if (isError) rt.stoppedWithError = true
      pushStep(rt, scope, node, {
        incomingEdgeId,
        status: isError ? 'error' : 'stopped',
        detailNb: isError ? `Stoppet med feil: ${reason}` : `Stoppet rent: ${reason}`,
        detailEn: isError ? `Stopped with error: ${reason}` : `Stopped cleanly: ${reason}`,
        evaluatedValues: { reason, error: isError },
      })
      break
    }

    if (node.type === 'macro.call') {
      const macroId = String(node.config.macroId ?? '')
      const macro = (rt.graph.macros ?? []).find((m) => m.id === macroId)
      if (!macro || rt.macroDepth >= MAX_MACRO_DEPTH) {
        pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'error',
          detailNb: `Makrokall mislyktes (${macro ? 'maks dybde' : 'ukjent makro'})`,
          detailEn: `Macro call failed (${macro ? 'max depth' : 'missing macro'})`,
          evaluatedValues: { macroId },
        })
        rt.stopped = true
        rt.stoppedWithError = true
        break
      }
      const params: Record<string, unknown> = {}
      const defaults =
        node.config.paramValues && typeof node.config.paramValues === 'object'
          ? (node.config.paramValues as Record<string, unknown>)
          : {}
      for (const pin of macro.inputs) {
        if (pin.type === 'exec') continue
        const inVal = evalInput(rt, scope, node, pin.id, new Set())
        params[pin.id] = inVal.connected ? inVal.value : defaults[pin.id] ?? ''
      }
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'macro',
          detailNb: `Kjører makro «${macro.name}»`,
          detailEn: `Running macro "${macro.name}"`,
          evaluatedValues: params,
        })
      ) {
        return
      }
      const macroScope = buildScope(macro.nodes, macro.edges, macro, params)
      const inNode = macro.nodes.find((n) => n.type === 'macro.input')
      if (inNode) {
        rt.macroDepth++
        executeChain(rt, macroScope, getNextExec(macroScope, inNode.id, 'exec_out'))
        rt.macroDepth--
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    if (node.type === 'raw.yaml') {
      if (
        !pushStep(rt, scope, node, {
          incomingEdgeId,
          status: 'service',
          detailNb: `[Dry-Run] Utførte rå YAML-blokk`,
          detailEn: `[Dry-Run] Executed raw YAML block`,
          evaluatedValues: { role: String(node.config.role ?? 'action') },
        })
      ) {
        return
      }
      current = getNextExec(scope, node.id, 'exec_out')
      continue
    }

    break
  }
}

export function simulateVanaheimGraph(graph: VanaheimGraph, options: SimulationOptions): SimulationResult {
  const scope = buildScope(graph.nodes, graph.edges)
  const triggers = graph.nodes.filter((n) => {
    if (n.disabled) return false
    const def = getNodeDefinition(n.type)
    return def?.category === 'trigger' || (n.type === 'raw.yaml' && n.config.role === 'trigger')
  })

  const rawTriggerSel = options.triggerNodeId ?? ''
  const runAllTriggers = rawTriggerSel === '__all__' || (rawTriggerSel === '' && triggers.length > 1)
  const [selectedBaseId, selectedPort] = rawTriggerSel.includes(':')
    ? rawTriggerSel.split(':')
    : [rawTriggerSel, '']

  const activeTrigger =
    (selectedBaseId && selectedBaseId !== '__all__' ? triggers.find((t) => t.id === selectedBaseId) : undefined) ??
    triggers[0]

  const virtualEntities: Record<string, { state: string; attributes: Record<string, unknown> }> = {}
  for (const [id, entity] of Object.entries(options.states)) {
    virtualEntities[id] = { state: entity.state, attributes: { ...entity.attributes } }
  }
  for (const [id, val] of Object.entries(options.entityOverrides)) {
    if (val !== '') {
      virtualEntities[id] = { state: val, attributes: virtualEntities[id]?.attributes ?? {} }
    }
  }

  const variables: Record<string, unknown> = {}
  for (const v of graph.variables) {
    variables[v.name] = parseLiteral(v.initialValue, v.type)
  }

  const computeTriggerContext = (trg: VanaheimNode | undefined) => {
    const entityId = String(trg?.config.entity_id ?? '').trim()
    const newState =
      (entityId && options.entityOverrides[entityId]) ||
      String(trg?.config.to ?? '').trim() ||
      (entityId ? virtualEntities[entityId]?.state : undefined) ||
      'on'
    const numericValue = toNumber(
      (entityId && options.entityOverrides[entityId]) ||
        trg?.config.above ||
        trg?.config.below ||
        (entityId ? virtualEntities[entityId]?.state : 0)
    )
    return { entityId, newState, numericValue, eventData: {} as Record<string, unknown> }
  }

  const rt: RuntimeState = {
    graph,
    options,
    virtualEntities,
    variables,
    repeatContext: null,
    triggerContext: computeTriggerContext(activeTrigger),
    virtualTimeSec: 0,
    steps: [],
    visitedNodeIds: new Set(),
    visitedEdgeIds: new Set(),
    nodeValuesById: {},
    stopped: false,
    stoppedWithError: false,
    truncated: false,
    maxSteps: options.maxSteps ?? 200,
    macroDepth: 0,
  }

  const runSingleTrigger = (trg: VanaheimNode, portOverride: string) => {
    rt.triggerContext = computeTriggerContext(trg)
    if (trg.type === 'trigger.schedule' && (portOverride === '' || portOverride === 'both')) {
      const startAt = String(trg.config.startAt ?? '19:00').slice(0, 5)
      const endAt = String(trg.config.endAt ?? '07:00').slice(0, 5)
      const startNext = getNextExec(scope, trg.id, 'start_out')
      const endNext = getNextExec(scope, trg.id, 'end_out')
      recordNodeValue(rt, scope, trg.id, 'fired', true)

      pushStep(rt, scope, trg, {
        status: 'trigger',
        detailNb: `Trigger utløst (${trg.label || trg.id} · Start ${startAt})`,
        detailEn: `Trigger fired (${trg.label || trg.id} · Start ${startAt})`,
        evaluatedValues: { phase: 'start', at: startAt },
      })
      executeChain(rt, scope, startNext)

      if (!rt.stopped && endNext) {
        const startSec = parseClockSeconds(startAt)
        const endSec = parseClockSeconds(endAt)
        let deltaSec = endSec - startSec
        if (deltaSec <= 0) deltaSec += 24 * 3600
        rt.virtualTimeSec += deltaSec
        pushStep(rt, scope, trg, {
          status: 'trigger',
          detailNb: `Trigger utløst (${trg.label || trg.id} · Slutt ${endAt})`,
          detailEn: `Trigger fired (${trg.label || trg.id} · End ${endAt})`,
          evaluatedValues: { phase: 'end', at: endAt },
        })
        executeChain(rt, scope, endNext)
      }
      return
    }

    const startHandle =
      trg.type === 'trigger.schedule'
        ? portOverride === 'end'
          ? 'end_out'
          : 'start_out'
        : 'exec_out'
    const schedSuffixNb =
      trg.type === 'trigger.schedule'
        ? startHandle === 'end_out'
          ? ` (Slutt ${String(trg.config.endAt ?? '').slice(0, 5)})`
          : ` (Start ${String(trg.config.startAt ?? '').slice(0, 5)})`
        : ''
    const schedSuffixEn =
      trg.type === 'trigger.schedule'
        ? startHandle === 'end_out'
          ? ` (End ${String(trg.config.endAt ?? '').slice(0, 5)})`
          : ` (Start ${String(trg.config.startAt ?? '').slice(0, 5)})`
        : ''
    recordNodeValue(rt, scope, trg.id, 'fired', true)
    pushStep(rt, scope, trg, {
      status: 'trigger',
      detailNb: `Trigger utløst (${trg.label || trg.id}${schedSuffixNb})`,
      detailEn: `Trigger fired (${trg.label || trg.id}${schedSuffixEn})`,
      evaluatedValues: rt.triggerContext.entityId
        ? { entity_id: rt.triggerContext.entityId, state: rt.triggerContext.newState }
        : { fired: true },
    })
    executeChain(rt, scope, getNextExec(scope, trg.id, startHandle))
  }

  if (triggers.length > 0) {
    if (runAllTriggers) {
      for (const trg of triggers) {
        if (rt.stopped) break
        runSingleTrigger(trg, 'both')
      }
    } else if (activeTrigger) {
      runSingleTrigger(activeTrigger, selectedPort)
    }
  } else {
    rt.stoppedWithError = true
    rt.steps.push({
      stepIndex: 0,
      nodeId: '_graph',
      nodeType: 'graph',
      nodeLabel: graph.name,
      status: 'error',
      virtualTimeSec: 0,
      detailNb: 'FEIL: Grafen har ingen aktiv trigger-node å starte simuleringen fra.',
      detailEn: 'ERROR: Graph has no active trigger node to start simulation from.',
      evaluatedValues: {},
      variablesSnapshot: { ...rt.variables },
    })
  }

  return {
    steps: rt.steps,
    visitedNodeIds: Array.from(rt.visitedNodeIds),
    visitedEdgeIds: Array.from(rt.visitedEdgeIds),
    nodeValuesById: rt.nodeValuesById,
    finalVariables: rt.variables,
    totalVirtualTimeSec: rt.virtualTimeSec,
    stoppedWithError: rt.stoppedWithError,
    truncated: rt.truncated,
  }
}

function parseClockSeconds(raw: string): number {
  const parts = raw.trim().split(':').map(Number)
  if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 3600 + parts[1] * 60 + (parts[2] ?? 0)
  }
  return 0
}

export function formatSimulationAsText(
  graphName: string,
  sim: SimulationResult,
  lang: 'nb' | 'en',
  timestampIso = new Date().toISOString()
): string {
  const status = sim.stoppedWithError
    ? lang === 'nb'
      ? 'STOPPET MED FEIL'
      : 'STOPPED WITH ERROR'
    : lang === 'nb'
      ? 'OK (FULLFØRT)'
      : 'OK (COMPLETED)'
  const lines: string[] = [
    `[${timestampIso}] Blueprints Simulator · ${graphName} · ${status} · ${sim.steps.length} ${lang === 'nb' ? 'steg' : 'steps'} (${formatVirtualClock(sim.totalVirtualTimeSec)})`,
  ]
  for (const step of sim.steps) {
    const detail = lang === 'nb' ? step.detailNb : step.detailEn
    const svc = step.serviceCall
      ? ` | ${step.serviceCall.action}${step.serviceCall.target ? ` -> ${step.serviceCall.target}` : ''}${step.serviceCall.data && Object.keys(step.serviceCall.data).length > 0 ? ` ${JSON.stringify(step.serviceCall.data)}` : ''}`
      : ''
    lines.push(
      `  #${step.stepIndex + 1} [${formatVirtualClock(step.virtualTimeSec)}] [${step.status.toUpperCase()}] ${step.nodeLabel} (${step.nodeId}): ${detail}${svc}`
    )
  }
  return lines.join('\n')
}
