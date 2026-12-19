import { memo } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import {
  AlertTriangle,
  Boxes,
  Code2,
  Cpu,
  GitBranch,
  Play,
  Variable,
  Zap,
} from 'lucide-react'
import {
  CATEGORY_META,
  getNodeDefinition,
  getNodePins,
  normalizeSwitchCases,
  PIN_COLORS,
  type NodePinContext,
} from '../nodes/registry'
import type { DiagnosticItem, NodeCategory, VanaheimNode } from '../types/graph'

export interface BlueprintNodeData extends Record<string, unknown> {
  vanaheimNode: VanaheimNode
  lang: 'nb' | 'en'
  pinCtx: NodePinContext
  diagnostics: DiagnosticItem[]
  highlightedFromYaml: boolean
  isYamlOverridden: boolean
  liveEntityBadge?: string
  simState?: 'active' | 'visited' | 'error' | null
  simBadge?: string
  traceState?: 'hit' | 'error' | null
}

export type BlueprintFlowNode = Node<BlueprintNodeData, 'blueprint'>

function CategoryIcon({ category }: { category: NodeCategory }) {
  switch (category) {
    case 'trigger':
      return <Zap className="w-3.5 h-3.5 shrink-0 text-rose-100" />
    case 'flow':
      return <GitBranch className="w-3.5 h-3.5 shrink-0 text-indigo-100" />
    case 'data':
      return <Cpu className="w-3.5 h-3.5 shrink-0 text-emerald-100" />
    case 'variable':
      return <Variable className="w-3.5 h-3.5 shrink-0 text-fuchsia-100" />
    case 'action':
      return <Play className="w-3.5 h-3.5 shrink-0 text-cyan-100" />
    case 'macro':
      return <Boxes className="w-3.5 h-3.5 shrink-0 text-amber-100" />
    case 'raw':
      return <Code2 className="w-3.5 h-3.5 shrink-0 text-amber-100" />
  }
}

function summarizeNodeConfig(node: VanaheimNode, pinCtx: NodePinContext): string {
  const cfg = node.config
  switch (node.type) {
    case 'trigger.state': {
      const entity = String(cfg.entity_id ?? '').trim() || '—'
      const to = String(cfg.to ?? '').trim()
      return to ? `${entity} → ${to}` : entity
    }
    case 'trigger.numeric_state': {
      const entity = String(cfg.entity_id ?? '').trim() || '—'
      const parts = [
        String(cfg.above ?? '').trim() ? `> ${cfg.above}` : '',
        String(cfg.below ?? '').trim() ? `< ${cfg.below}` : '',
      ].filter(Boolean)
      const modeTag =
        cfg.evalMode === 'always_enforce'
          ? ' · ⚡'
          : cfg.evalMode === 'crossing_and_start'
            ? ' · ↻'
            : ''
      return parts.length ? `${entity} (${parts.join(', ')})${modeTag}` : `${entity}${modeTag}`
    }
    case 'trigger.time':
      return `@ ${String(cfg.at ?? '07:00').slice(0, 5)}`
    case 'trigger.schedule':
      return `${String(cfg.startAt ?? '19:00').slice(0, 5)} → ${String(cfg.endAt ?? '07:00').slice(0, 5)}`
    case 'trigger.event':
      return String(cfg.event_type ?? '').trim() || 'event'
    case 'trigger.virtual_button': {
      const name = String(cfg.buttonName ?? '').trim() || String(cfg.buttonId ?? 'button')
      return cfg.mode === 'input_button'
        ? `🔘 ${String(cfg.entity_id ?? '').trim() || name}`
        : `🔘 ${name} (${String(cfg.buttonId ?? '')})`
    }
    case 'data.get_state': {
      const entity = String(cfg.entity_id ?? '').trim() || 'entity'
      const attr = String(cfg.attribute ?? '').trim()
      return attr ? `${entity}.${attr}` : entity
    }
    case 'data.compare':
      return `A ${String(cfg.operator ?? '>')} ${String(cfg.fallbackB ?? 'B')}`
    case 'data.time_condition':
      return `${String(cfg.after ?? '19:00:00').slice(0, 5)} – ${String(cfg.before ?? '07:00:00').slice(0, 5)}`
    case 'data.logic':
      return String(cfg.operator ?? 'and').toUpperCase()
    case 'data.math':
      return String(cfg.operator ?? 'add').toUpperCase()
    case 'data.constant':
      return `${String(cfg.valueType ?? 'number')}: ${String(cfg.value ?? '')}`
    case 'var.get':
      return `$${String(cfg.varName ?? '').trim() || '?'}`
    case 'var.set':
      return `$${String(cfg.varName ?? '').trim() || '?'} = ${String(cfg.fallbackValue ?? '…')}`
    case 'ha.helper_set':
      return `${String(cfg.helperDomain ?? 'input_boolean')} · ${String(cfg.entity_id ?? '').trim() || '—'}`
    case 'flow.switch':
      return `${normalizeSwitchCases(cfg.cases).length} cases`
    case 'flow.parallel':
      return `${Number(cfg.branchCount ?? 2)} parallel`
    case 'flow.repeat': {
      const mode = String(cfg.mode ?? 'count')
      return mode === 'count' ? `repeat ×${Number(cfg.count ?? 3)}` : `repeat (${mode})`
    }
    case 'flow.wait_for_trigger': {
      const kind = String(cfg.waitKind ?? 'state')
      const target = kind === 'template' ? 'template' : String(cfg.entity_id ?? '').trim() || '—'
      const timeout = String(cfg.timeout ?? '').trim()
      return timeout ? `${target} · ⏱ ${timeout}` : target
    }
    case 'flow.wait_until_time':
      return `⏱ → ${String(cfg.at ?? '21:00:00').slice(0, 5)}`
    case 'action.call_service': {
      const act = String(cfg.action ?? '').trim() || 'action'
      const ent = String(cfg.entity_id ?? '').trim()
      return ent ? `${act} · ${ent}` : act
    }
    case 'action.delay':
      return `⏱ ${String(cfg.duration ?? '00:00:30')}`
    case 'action.stop':
      return cfg.isError ? `⛔ ${String(cfg.reason ?? 'error')}` : `⏹ ${String(cfg.reason ?? 'stop')}`
    case 'flow.sequence':
      return `${Number(cfg.stepCount ?? 2)} steps`
    case 'macro.call': {
      const m = pinCtx.macros?.find((item) => item.id === String(cfg.macroId ?? ''))
      return m ? `ƒ ${m.name}` : 'ƒ (select macro)'
    }
    case 'raw.yaml':
      return `YAML (${String(cfg.role ?? 'action')})`
    default:
      return ''
  }
}

export const BlueprintNode = memo(function BlueprintNode({ data, selected }: NodeProps<BlueprintFlowNode>) {
  const {
    vanaheimNode,
    lang,
    pinCtx,
    diagnostics,
    highlightedFromYaml,
    isYamlOverridden,
    liveEntityBadge,
    simState,
    simBadge,
    traceState,
  } = data
  const def = getNodeDefinition(vanaheimNode.type)
  const category: NodeCategory = def?.category ?? 'action'
  const meta = CATEGORY_META[category]
  const pins = getNodePins(vanaheimNode, pinCtx)
  const inputPins = pins.filter((p) => p.direction === 'in')
  const outputPins = pins.filter((p) => p.direction === 'out')

  const hasError = diagnostics.some((d) => d.severity === 'error')
  const hasWarning = !hasError && diagnostics.some((d) => d.severity === 'warning')
  const hasSafeContinue = vanaheimNode.config.continueOnError === true
  const title = vanaheimNode.label?.trim() || (def ? (lang === 'nb' ? def.titleNb : def.titleEn) : vanaheimNode.type)
  const summary = summarizeNodeConfig(vanaheimNode, pinCtx)

  const ringClass =
    simState === 'active'
      ? 'ring-2 ring-emerald-400 shadow-[0_0_28px_-2px_rgba(52,211,153,0.85)]'
      : simState === 'error' || traceState === 'error'
        ? 'ring-2 ring-rose-500 shadow-[0_0_24px_-4px_rgba(244,63,94,0.8)]'
        : simState === 'visited'
          ? 'ring-1 ring-emerald-500/70 shadow-[0_0_16px_-6px_rgba(16,185,129,0.55)]'
          : traceState === 'hit'
            ? 'ring-2 ring-violet-400 shadow-[0_0_22px_-4px_rgba(167,139,250,0.75)]'
            : selected
              ? 'ring-2 ring-cyan-400 shadow-[0_0_24px_-4px_rgba(34,211,238,0.65)]'
              : highlightedFromYaml
                ? 'ring-2 ring-amber-400 shadow-[0_0_24px_-4px_rgba(251,191,36,0.65)]'
                : hasError
                  ? 'ring-1 ring-rose-500/80'
                  : ''

  return (
    <div
      className={`min-w-[225px] max-w-[285px] rounded-xl bg-slate-950/[0.97] border ${meta.border} shadow-xl transition-shadow ${ringClass} ${
        vanaheimNode.disabled ? 'opacity-50 grayscale-[40%]' : ''
      }`}
    >
      {/* Blueprint colored header */}
      <div
        className={`px-3 py-1.5 rounded-t-[11px] bg-gradient-to-r ${meta.headerBg} flex items-center justify-between gap-2 border-b border-white/10`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <CategoryIcon category={category} />
          <span className="text-[11px] font-bold tracking-wide text-white truncate">{title}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasSafeContinue && (
            <span
              className="px-1.5 py-0.5 rounded bg-emerald-950/85 border border-emerald-400/60 text-[9px] font-bold text-emerald-200 tracking-wider"
              title="continue_on_error: true"
            >
              SAFE
            </span>
          )}
          {isYamlOverridden && (
            <span
              className="px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-300/60 text-[9px] font-bold text-amber-200 tracking-wider"
              title="YAML override active"
            >
              YAML
            </span>
          )}
          {(hasError || hasWarning) && (
            <span
              className={`p-0.5 rounded ${hasError ? 'bg-rose-950/90 text-rose-300' : 'bg-amber-950/90 text-amber-300'}`}
              title={diagnostics.map((d) => (lang === 'nb' ? d.messageNb : d.messageEn)).join('\n')}
            >
              <AlertTriangle className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>

      {/* Pins row area */}
      <div className="px-2.5 py-2 flex items-start justify-between gap-4">
        {/* Left: Input pins */}
        <div className="flex flex-col gap-2 min-w-0">
          {inputPins.map((pin) => {
            const color = PIN_COLORS[pin.type]
            const isExec = pin.type === 'exec'
            return (
              <div key={pin.id} className="relative flex items-center gap-1.5 h-5">
                <Handle
                  type="target"
                  position={Position.Left}
                  id={pin.id}
                  style={{
                    left: -16,
                    width: isExec ? 13 : 11,
                    height: isExec ? 13 : 11,
                    background: color,
                    border: '2px solid #020617',
                    borderRadius: isExec ? '2px' : '9999px',
                    clipPath: isExec ? 'polygon(0 0, 65% 0, 100% 50%, 65% 100%, 0 100%)' : undefined,
                  }}
                />
                <span className="text-[11px] text-slate-200 font-medium truncate">
                  {lang === 'nb' ? pin.labelNb : pin.labelEn}
                </span>
              </div>
            )
          })}
        </div>

        {/* Right: Output pins */}
        <div className="flex flex-col gap-2 items-end min-w-0 ml-auto">
          {outputPins.map((pin) => {
            const color = PIN_COLORS[pin.type]
            const isExec = pin.type === 'exec'
            return (
              <div key={pin.id} className="relative flex items-center gap-1.5 h-5">
                <span className="text-[11px] text-slate-200 font-medium truncate">
                  {lang === 'nb' ? pin.labelNb : pin.labelEn}
                </span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={pin.id}
                  style={{
                    right: -16,
                    width: isExec ? 13 : 11,
                    height: isExec ? 13 : 11,
                    background: color,
                    border: '2px solid #020617',
                    borderRadius: isExec ? '2px' : '9999px',
                    clipPath: isExec ? 'polygon(0 0, 65% 0, 100% 50%, 65% 100%, 0 100%)' : undefined,
                  }}
                />
              </div>
            )
          })}
        </div>
      </div>

      {/* Compact config summary + live/sim badges */}
      {(summary || liveEntityBadge || simBadge) && (
        <div className="px-3 py-1.5 rounded-b-[11px] bg-slate-900/80 border-t border-slate-800/90 space-y-1">
          {summary && <div className="text-[10px] font-mono text-slate-400 truncate">{summary}</div>}
          {(liveEntityBadge || simBadge) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {liveEntityBadge && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/35 text-[9px] font-mono text-cyan-200 truncate max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                  <span className="truncate">{liveEntityBadge}</span>
                </span>
              )}
              {simBadge && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-400/45 text-[9px] font-mono text-emerald-200 truncate max-w-full">
                  {simBadge}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
})
