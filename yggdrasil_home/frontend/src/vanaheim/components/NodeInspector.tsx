import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Boxes,
  Check,
  Code2,
  Copy,
  Plus,
  Power,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import type { HAEntityState } from '../../types/ha'
import { useLanguage } from '../../i18n/LanguageContext'
import { getNodeDefinition, normalizeSwitchCases } from '../nodes/registry'
import type {
  AutomationMode,
  DiagnosticItem,
  NodeYamlResult,
  VanaheimGraph,
  VanaheimNode,
} from '../types/graph'

interface NodeInspectorProps {
  graph: VanaheimGraph
  selectedNode: VanaheimNode | null
  nodeYaml?: NodeYamlResult
  diagnostics: DiagnosticItem[]
  states: Record<string, HAEntityState>
  onUpdateNode: (nodeId: string, updater: (node: VanaheimNode) => VanaheimNode) => void
  onDeleteNode: (nodeId: string) => void
  onUpdateGraphMeta: (updater: (graph: VanaheimGraph) => VanaheimGraph) => void
  onDeleteGraph: () => void
  onOpenMacroEditor?: (macroId: string) => void
}

const COMMON_SERVICES = [
  'light.turn_on',
  'light.turn_off',
  'light.toggle',
  'switch.turn_on',
  'switch.turn_off',
  'switch.toggle',
  'climate.set_temperature',
  'climate.set_hvac_mode',
  'cover.open_cover',
  'cover.close_cover',
  'input_boolean.turn_on',
  'input_boolean.turn_off',
  'input_number.set_value',
  'scene.turn_on',
  'script.turn_on',
  'notify.persistent_notification',
  'homeassistant.turn_on',
  'homeassistant.turn_off',
]

export function NodeInspector({
  graph,
  selectedNode,
  nodeYaml,
  diagnostics,
  states,
  onUpdateNode,
  onDeleteNode,
  onUpdateGraphMeta,
  onDeleteGraph,
  onOpenMacroEditor,
}: NodeInspectorProps) {
  const { lang, t } = useLanguage()
  const [activeTab, setActiveTab] = useState<'props' | 'yaml'>('props')
  const [copied, setCopied] = useState(false)
  const [confirmDeleteGraph, setConfirmDeleteGraph] = useState(false)

  const entityOptions = useMemo(() => {
    return Object.values(states)
      .map((e) => ({
        id: e.entity_id,
        name: String(e.attributes.friendly_name ?? e.entity_id),
        state: e.state,
      }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }, [states])

  const nodeDiagnostics = useMemo(
    () => (selectedNode ? diagnostics.filter((d) => d.nodeId === selectedNode.id) : []),
    [diagnostics, selectedNode]
  )

  const copyNodeYaml = async () => {
    if (!nodeYaml) return
    try {
      await navigator.clipboard.writeText(nodeYaml.effectiveYaml)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // clipboard unavailable
    }
  }

  // Graph-level inspector when no node is selected
  if (!selectedNode) {
    return (
      <div className="h-full flex flex-col bg-slate-950/80 border-l border-slate-800/90">
        <div className="px-3.5 py-2.5 border-b border-slate-800/90 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">{t.vanaheimGraphSettings}</span>
          <span className="text-[10px] font-mono text-slate-500">{graph.id}</span>
        </div>

        <div className="p-3.5 space-y-3.5 overflow-y-auto flex-1 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              {t.vanaheimGraphName}
            </label>
            <input
              type="text"
              value={graph.name}
              onChange={(e) => {
                const name = e.target.value
                onUpdateGraphMeta((g) => ({
                  ...g,
                  name,
                  automation: { ...g.automation, alias: g.automation.alias === g.name ? name : g.automation.alias },
                }))
              }}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              {t.vanaheimAutomationAlias}
            </label>
            <input
              type="text"
              value={graph.automation.alias}
              onChange={(e) =>
                onUpdateGraphMeta((g) => ({
                  ...g,
                  automation: { ...g.automation, alias: e.target.value },
                }))
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              {t.vanaheimDescription}
            </label>
            <textarea
              rows={2}
              value={graph.automation.description ?? ''}
              onChange={(e) =>
                onUpdateGraphMeta((g) => ({
                  ...g,
                  description: e.target.value,
                  automation: { ...g.automation, description: e.target.value },
                }))
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                {t.vanaheimExecutionMode}
              </label>
              <select
                value={graph.automation.mode}
                onChange={(e) =>
                  onUpdateGraphMeta((g) => ({
                    ...g,
                    automation: { ...g.automation, mode: e.target.value as AutomationMode },
                  }))
                }
                className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                <option value="single">single</option>
                <option value="restart">restart</option>
                <option value="queued">queued</option>
                <option value="parallel">parallel</option>
              </select>
            </div>

            {(graph.automation.mode === 'queued' || graph.automation.mode === 'parallel') && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Max</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={graph.automation.max ?? 10}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10)
                    onUpdateGraphMeta((g) => ({
                      ...g,
                      automation: {
                        ...g.automation,
                        max: Number.isFinite(parsed) && parsed > 0 ? parsed : 10,
                      },
                    }))
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1 text-[11px] text-slate-400">
            <div className="flex justify-between">
              <span>{t.vanaheimNodesCount}</span>
              <span className="text-slate-200 font-semibold tabular-nums">{graph.nodes.length}</span>
            </div>
            <div className="flex justify-between">
              <span>{t.vanaheimConnectionsCount}</span>
              <span className="text-slate-200 font-semibold tabular-nums">{graph.edges.length}</span>
            </div>
            <div className="flex justify-between">
              <span>{t.vanaheimVariablesTitle}</span>
              <span className="text-slate-200 font-semibold tabular-nums">{graph.variables.length}</span>
            </div>
            <div className="flex justify-between">
              <span>{t.vanaheimMacrosTitle}</span>
              <span className="text-slate-200 font-semibold tabular-nums">{(graph.macros ?? []).length}</span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">{t.vanaheimSelectNodeHint}</p>

          <div className="pt-3 border-t border-slate-800/80">
            {!confirmDeleteGraph ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteGraph(true)}
                className="w-full px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.vanaheimDeleteGraph}</span>
              </button>
            ) : (
              <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 space-y-2">
                <p className="text-[11px] text-rose-200">{t.vanaheimDeleteGraphConfirm}</p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteGraph(false)
                      onDeleteGraph()
                    }}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    {t.vanaheimConfirmDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGraph(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  const def = getNodeDefinition(selectedNode.type)
  const isBoundaryMacroNode = selectedNode.type === 'macro.input' || selectedNode.type === 'macro.output'
  const setConfig = (patch: Record<string, unknown>) => {
    onUpdateNode(selectedNode.id, (n) => ({
      ...n,
      config: { ...n.config, ...patch },
    }))
  }

  const yamlOverrideEnabled = Boolean(selectedNode.yamlOverride?.enabled)
  const yamlOverrideRaw = selectedNode.yamlOverride?.raw ?? nodeYaml?.generatedYaml ?? ''

  const toggleYamlOverride = (enabled: boolean) => {
    onUpdateNode(selectedNode.id, (n) => ({
      ...n,
      yamlOverride: {
        enabled,
        raw: n.yamlOverride?.raw?.trim() ? n.yamlOverride.raw : nodeYaml?.generatedYaml ?? '',
      },
    }))
  }

  const updateYamlOverrideRaw = (raw: string) => {
    onUpdateNode(selectedNode.id, (n) => ({
      ...n,
      yamlOverride: { enabled: true, raw },
    }))
  }

  const resetYamlOverride = () => {
    onUpdateNode(selectedNode.id, (n) => ({
      ...n,
      yamlOverride: { enabled: false, raw: nodeYaml?.generatedYaml ?? '' },
    }))
  }

  const entityDatalistId = `vanaheim-entities-${selectedNode.id}`
  const serviceDatalistId = `vanaheim-services-${selectedNode.id}`

  return (
    <div className="h-full flex flex-col bg-slate-950/80 border-l border-slate-800/90">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800/90 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-white truncate">
            {def ? (lang === 'nb' ? def.titleNb : def.titleEn) : selectedNode.type}
          </div>
          <div className="text-[10px] font-mono text-slate-500 truncate">{selectedNode.id}</div>
        </div>
        {!isBoundaryMacroNode && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateNode(selectedNode.id, (n) => ({ ...n, disabled: !n.disabled }))
              }
              title={selectedNode.disabled ? t.vanaheimEnableNode : t.vanaheimDisableNode}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                selectedNode.disabled
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteNode(selectedNode.id)}
              title={t.vanaheimDeleteNode}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-rose-400 hover:bg-rose-500/15 hover:border-rose-500/40 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Tabs: Properties | YAML (every node has its own YAML tab) */}
      <div className="px-2.5 pt-2 pb-0 border-b border-slate-800/90 flex gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('props')}
          className={`flex-1 px-2.5 py-1.5 rounded-t-lg text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            activeTab === 'props'
              ? 'border-cyan-400 text-cyan-200 bg-cyan-500/10'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{t.vanaheimTabProperties}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('yaml')}
          className={`flex-1 px-2.5 py-1.5 rounded-t-lg text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
            activeTab === 'yaml'
              ? 'border-amber-400 text-amber-200 bg-amber-500/10'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>YAML</span>
          {yamlOverrideEnabled && (
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          )}
        </button>
      </div>

      {/* Tab Body */}
      <div className="p-3.5 overflow-y-auto flex-1 space-y-3 text-xs">
        {nodeDiagnostics.length > 0 && (
          <div className="space-y-1.5">
            {nodeDiagnostics.map((d, idx) => (
              <div
                key={`${d.code}-${idx}`}
                className={`p-2 rounded-lg border text-[11px] flex items-start gap-1.5 ${
                  d.severity === 'error'
                    ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                    : d.severity === 'info'
                      ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-200'
                      : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{lang === 'nb' ? d.messageNb : d.messageEn}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'props' ? (
          <div className="space-y-3">
            {yamlOverrideEnabled && (
              <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200">
                {t.vanaheimYamlOverrideNotice}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                {t.vanaheimNodeLabel}
              </label>
              <input
                type="text"
                value={selectedNode.label ?? ''}
                placeholder={def ? (lang === 'nb' ? def.titleNb : def.titleEn) : ''}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, (n) => ({ ...n, label: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <datalist id={entityDatalistId}>
              {entityOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name} ({opt.state})
                </option>
              ))}
            </datalist>
            <datalist id={serviceDatalistId}>
              {COMMON_SERVICES.map((svc) => (
                <option key={svc} value={svc} />
              ))}
            </datalist>

            {/* Trigger: State */}
            {selectedNode.type === 'trigger.state' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">entity_id</label>
                  <input
                    list={entityDatalistId}
                    value={String(selectedNode.config.entity_id ?? '')}
                    placeholder="binary_sensor.example"
                    onChange={(e) => setConfig({ entity_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">from</label>
                    <input
                      value={String(selectedNode.config.from ?? '')}
                      onChange={(e) => setConfig({ from: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">to</label>
                    <input
                      value={String(selectedNode.config.to ?? '')}
                      onChange={(e) => setConfig({ to: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">for (HH:MM:SS)</label>
                  <input
                    value={String(selectedNode.config.forDuration ?? '')}
                    placeholder="00:02:00"
                    onChange={(e) => setConfig({ forDuration: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
              </>
            )}

            {/* Trigger: Numeric State */}
            {selectedNode.type === 'trigger.numeric_state' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">entity_id</label>
                  <input
                    list={entityDatalistId}
                    value={String(selectedNode.config.entity_id ?? '')}
                    placeholder="sensor.example"
                    onChange={(e) => setConfig({ entity_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">above</label>
                    <input
                      value={String(selectedNode.config.above ?? '')}
                      onChange={(e) => setConfig({ above: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">below</label>
                    <input
                      value={String(selectedNode.config.below ?? '')}
                      onChange={(e) => setConfig({ below: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">attribute</label>
                  <input
                    value={String(selectedNode.config.attribute ?? '')}
                    onChange={(e) => setConfig({ attribute: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">for (HH:MM:SS)</label>
                  <input
                    value={String(selectedNode.config.forDuration ?? '')}
                    placeholder="00:02:00"
                    onChange={(e) => setConfig({ forDuration: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                {(() => {
                  const evalMode = String(selectedNode.config.evalMode ?? 'crossing')
                  return (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-400">
                        {t.vanaheim.numericEvalModeLabel}
                      </label>
                      <select
                        value={evalMode}
                        onChange={(e) => setConfig({ evalMode: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 text-[11px]"
                      >
                        <option value="crossing_and_start">{t.vanaheim.numericEvalCrossingStart}</option>
                        <option value="always_enforce">{t.vanaheim.numericEvalAlways}</option>
                        <option value="crossing">{t.vanaheim.numericEvalCrossingOnly}</option>
                      </select>
                      <p className="text-[10px] leading-relaxed text-slate-400">
                        {evalMode === 'always_enforce'
                          ? t.vanaheim.numericEvalAlwaysHint
                          : evalMode === 'crossing_and_start'
                            ? t.vanaheim.numericEvalCrossingStartHint
                            : t.vanaheim.numericEvalCrossingOnlyHint}
                      </p>
                    </div>
                  )
                })()}
              </>
            )}

            {/* Trigger: Time */}
            {selectedNode.type === 'trigger.time' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">at (HH:MM)</label>
                <input
                  type="time"
                  value={String(selectedNode.config.at ?? '07:00').slice(0, 5)}
                  onChange={(e) => setConfig({ at: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

            {/* Trigger: Schedule (Start -> End) */}
            {selectedNode.type === 'trigger.schedule' && (() => {
              const allDays = [
                { id: 'mon', nb: 'Man', en: 'Mon' },
                { id: 'tue', nb: 'Tir', en: 'Tue' },
                { id: 'wed', nb: 'Ons', en: 'Wed' },
                { id: 'thu', nb: 'Tor', en: 'Thu' },
                { id: 'fri', nb: 'Fre', en: 'Fri' },
                { id: 'sat', nb: 'Lør', en: 'Sat' },
                { id: 'sun', nb: 'Søn', en: 'Sun' },
              ]
              const activeDays = Array.isArray(selectedNode.config.weekdays)
                ? (selectedNode.config.weekdays as string[])
                : allDays.map((d) => d.id)
              const toggleDay = (id: string) => {
                const next = activeDays.includes(id)
                  ? activeDays.filter((d) => d !== id)
                  : [...activeDays, id]
                if (next.length > 0) setConfig({ weekdays: next })
              }
              return (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        {t.vanaheimScheduleStart}
                      </label>
                      <input
                        type="time"
                        value={String(selectedNode.config.startAt ?? '19:00').slice(0, 5)}
                        onChange={(e) => setConfig({ startAt: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        {t.vanaheimScheduleEnd}
                      </label>
                      <input
                        type="time"
                        value={String(selectedNode.config.endAt ?? '07:00').slice(0, 5)}
                        onChange={(e) => setConfig({ endAt: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-400">{t.vanaheimWeekdaysLabel}</div>
                    <div className="flex flex-wrap gap-1">
                      {allDays.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleDay(d.id)}
                          className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                            activeDays.includes(d.id)
                              ? 'bg-rose-500/25 border border-rose-400/50 text-rose-100'
                              : 'bg-slate-900 border border-slate-800 text-slate-500'
                          }`}
                        >
                          {lang === 'nb' ? d.nb : d.en}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-300/90 leading-relaxed">{t.vanaheimScheduleRestartNote}</p>
                </>
              )
            })()}

            {/* Trigger: Event */}
            {selectedNode.type === 'trigger.event' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">event_type</label>
                  <input
                    value={String(selectedNode.config.event_type ?? '')}
                    placeholder="zha_event"
                    onChange={(e) => setConfig({ event_type: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">event_data (JSON)</label>
                  <textarea
                    rows={3}
                    value={String(selectedNode.config.event_data ?? '{}')}
                    onChange={(e) => setConfig({ event_data: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
              </>
            )}

            {/* Trigger: Custom / Virtual Button */}
            {selectedNode.type === 'trigger.virtual_button' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {t.vanaheimButtonModeLabel}
                  </label>
                  <select
                    value={String(selectedNode.config.mode ?? 'event')}
                    onChange={(e) => setConfig({ mode: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                  >
                    <option value="event">{t.vanaheimButtonModeEvent}</option>
                    <option value="input_button">{t.vanaheimButtonModeEntity}</option>
                  </select>
                </div>
                {String(selectedNode.config.mode ?? 'event') === 'input_button' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      button / input_button entity_id
                    </label>
                    <input
                      list={entityDatalistId}
                      value={String(selectedNode.config.entity_id ?? '')}
                      placeholder="input_button.good_night"
                      onChange={(e) => setConfig({ entity_id: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        {t.vanaheimButtonNameLabel}
                      </label>
                      <input
                        value={String(selectedNode.config.buttonName ?? '')}
                        placeholder="God natt"
                        onChange={(e) => {
                          const buttonName = e.target.value
                          const slug = buttonName
                            .toLowerCase()
                            .normalize('NFKD')
                            .replace(/[\u0300-\u036f]/g, '')
                            .replace(/[^a-z0-9]+/g, '_')
                            .replace(/^_+|_+$/g, '')
                          setConfig({
                            buttonName,
                            ...(slug ? { buttonId: slug } : {}),
                          })
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">button_id</label>
                      <input
                        value={String(selectedNode.config.buttonId ?? '')}
                        onChange={(e) => setConfig({ buttonId: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                  </>
                )}
              </>
            )}

            {/* Flow: Branch */}
            {selectedNode.type === 'flow.branch' && (
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedNode.config.fallbackCondition !== false}
                  onChange={(e) => setConfig({ fallbackCondition: e.target.checked })}
                  className="accent-cyan-400"
                />
                <span>{t.vanaheimFallbackTrue}</span>
              </label>
            )}

            {/* Flow: Switch / Choose */}
            {selectedNode.type === 'flow.switch' && (() => {
              const cases = normalizeSwitchCases(selectedNode.config.cases)
              return (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      {t.vanaheimSwitchFallback}
                    </label>
                    <input
                      value={String(selectedNode.config.fallbackValue ?? '')}
                      onChange={(e) => setConfig({ fallbackValue: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-400">Cases ({cases.length}/6)</span>
                      {cases.length < 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig({
                              cases: [...cases, { label: `Case ${cases.length + 1}`, matchValue: '' }],
                            })
                          }
                          className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Case
                        </button>
                      )}
                    </div>
                    {cases.map((c, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
                        <input
                          value={c.label}
                          placeholder="Label"
                          onChange={(e) => {
                            const next = cases.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                            setConfig({ cases: next })
                          }}
                          className="px-2 py-1 rounded bg-slate-900 border border-slate-700/80 text-slate-100 text-[11px]"
                        />
                        <input
                          value={c.matchValue}
                          placeholder="Match"
                          onChange={(e) => {
                            const next = cases.map((item, i) =>
                              i === idx ? { ...item, matchValue: e.target.value } : item
                            )
                            setConfig({ cases: next })
                          }}
                          className="px-2 py-1 rounded bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                        />
                        {cases.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setConfig({ cases: cases.filter((_, i) => i !== idx) })}
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            {/* Flow: Sequence */}
            {selectedNode.type === 'flow.sequence' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  {t.vanaheimSequenceSteps} (2–5)
                </label>
                <input
                  type="number"
                  min={2}
                  max={5}
                  value={Number(selectedNode.config.stepCount ?? 2)}
                  onChange={(e) => {
                    const v = Math.max(2, Math.min(5, Number.parseInt(e.target.value, 10) || 2))
                    setConfig({ stepCount: v })
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                />
              </div>
            )}

            {/* Flow: Parallel */}
            {selectedNode.type === 'flow.parallel' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  {t.vanaheimParallelBranches} (2–4)
                </label>
                <input
                  type="number"
                  min={2}
                  max={4}
                  value={Number(selectedNode.config.branchCount ?? 2)}
                  onChange={(e) => {
                    const v = Math.max(2, Math.min(4, Number.parseInt(e.target.value, 10) || 2))
                    setConfig({ branchCount: v })
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                />
              </div>
            )}

            {/* Flow: Repeat */}
            {selectedNode.type === 'flow.repeat' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Repeat Mode</label>
                  <select
                    value={String(selectedNode.config.mode ?? 'count')}
                    onChange={(e) => setConfig({ mode: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                  >
                    <option value="count">count</option>
                    <option value="while">while (condition)</option>
                    <option value="until">until (condition)</option>
                    <option value="for_each">for_each (list)</option>
                  </select>
                </div>
                {String(selectedNode.config.mode ?? 'count') === 'count' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">Count</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={Number(selectedNode.config.count ?? 3)}
                      onChange={(e) => setConfig({ count: Math.max(1, Number.parseInt(e.target.value, 10) || 1) })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                    />
                  </div>
                )}
                {String(selectedNode.config.mode ?? 'count') === 'for_each' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">for_each (JSON array)</label>
                    <textarea
                      rows={3}
                      value={String(selectedNode.config.itemsJson ?? '[]')}
                      onChange={(e) => setConfig({ itemsJson: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                )}
              </>
            )}

            {/* Flow: Wait for Trigger / Template */}
            {selectedNode.type === 'flow.wait_for_trigger' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Wait Type</label>
                  <select
                    value={String(selectedNode.config.waitKind ?? 'state')}
                    onChange={(e) => setConfig({ waitKind: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                  >
                    <option value="state">wait_for_trigger (state)</option>
                    <option value="template">wait_template</option>
                  </select>
                </div>
                {String(selectedNode.config.waitKind ?? 'state') === 'template' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">wait_template</label>
                    <textarea
                      rows={3}
                      value={String(selectedNode.config.template ?? '')}
                      placeholder="{{ is_state('binary_sensor.example', 'off') }}"
                      onChange={(e) => setConfig({ template: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">entity_id</label>
                      <input
                        list={entityDatalistId}
                        value={String(selectedNode.config.entity_id ?? '')}
                        onChange={(e) => setConfig({ entity_id: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">to</label>
                        <input
                          value={String(selectedNode.config.to ?? '')}
                          onChange={(e) => setConfig({ to: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">for</label>
                        <input
                          value={String(selectedNode.config.forDuration ?? '')}
                          placeholder="00:02:00"
                          onChange={(e) => setConfig({ forDuration: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">timeout (HH:MM:SS)</label>
                  <input
                    value={String(selectedNode.config.timeout ?? '00:05:00')}
                    onChange={(e) => setConfig({ timeout: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedNode.config.continueOnTimeout !== false}
                    onChange={(e) => setConfig({ continueOnTimeout: e.target.checked })}
                    className="accent-cyan-400"
                  />
                  <span>continue_on_timeout</span>
                </label>
              </>
            )}

            {/* Flow: Wait Until Clock Time */}
            {selectedNode.type === 'flow.wait_until_time' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {t.vanaheimWaitUntilAt} (HH:MM)
                  </label>
                  <input
                    type="time"
                    value={String(selectedNode.config.at ?? '21:00').slice(0, 5)}
                    onChange={(e) => setConfig({ at: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    timeout ({t.vanaheimOptional})
                  </label>
                  <input
                    value={String(selectedNode.config.timeout ?? '')}
                    placeholder="04:00:00"
                    onChange={(e) => setConfig({ timeout: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <p className="p-2 rounded-lg bg-amber-950/35 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
                  {t.vanaheimWaitUntilRestartHint}
                </p>
              </>
            )}

            {/* Variables: Get / Set */}
            {(selectedNode.type === 'var.get' || selectedNode.type === 'var.set') && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {t.vanaheimVariableName}
                  </label>
                  <select
                    value={String(selectedNode.config.varName ?? '')}
                    onChange={(e) => setConfig({ varName: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  >
                    <option value="">—</option>
                    {graph.variables.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.type})
                      </option>
                    ))}
                  </select>
                </div>
                {selectedNode.type === 'var.set' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      {t.vanaheimFallbackValue}
                    </label>
                    <input
                      value={String(selectedNode.config.fallbackValue ?? '')}
                      onChange={(e) => setConfig({ fallbackValue: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                )}
              </>
            )}

            {/* HA Helper Set */}
            {selectedNode.type === 'ha.helper_set' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Helper Domain</label>
                  <select
                    value={String(selectedNode.config.helperDomain ?? 'input_boolean')}
                    onChange={(e) => setConfig({ helperDomain: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  >
                    <option value="input_boolean">input_boolean</option>
                    <option value="input_number">input_number</option>
                    <option value="input_text">input_text</option>
                    <option value="input_select">input_select</option>
                    <option value="counter">counter</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">entity_id</label>
                  <input
                    list={entityDatalistId}
                    value={String(selectedNode.config.entity_id ?? '')}
                    onChange={(e) => setConfig({ entity_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">value / option / op</label>
                  <input
                    value={String(selectedNode.config.value ?? '')}
                    placeholder={selectedNode.config.helperDomain === 'counter' ? 'increment | decrement | reset' : 'on'}
                    onChange={(e) => setConfig({ value: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedNode.config.continueOnError === true}
                    onChange={(e) => setConfig({ continueOnError: e.target.checked })}
                    className="accent-emerald-400"
                  />
                  <span>continue_on_error</span>
                </label>
              </>
            )}

            {/* Data: Get State */}
            {selectedNode.type === 'data.get_state' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">entity_id</label>
                  <input
                    list={entityDatalistId}
                    value={String(selectedNode.config.entity_id ?? '')}
                    placeholder="sensor.example"
                    onChange={(e) => setConfig({ entity_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">attribute</label>
                  <input
                    value={String(selectedNode.config.attribute ?? '')}
                    onChange={(e) => setConfig({ attribute: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedNode.config.asNumber)}
                    onChange={(e) => setConfig({ asNumber: e.target.checked })}
                    className="accent-emerald-400"
                  />
                  <span>{t.vanaheimParseAsNumber}</span>
                </label>
              </>
            )}

            {/* Data: Compare */}
            {selectedNode.type === 'data.compare' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Operator</label>
                  <select
                    value={String(selectedNode.config.operator ?? '>')}
                    onChange={(e) => setConfig({ operator: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono"
                  >
                    <option value="==">==</option>
                    <option value="!=">!=</option>
                    <option value=">">&gt;</option>
                    <option value=">=">&gt;=</option>
                    <option value="<">&lt;</option>
                    <option value="<=">&lt;=</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">A (fallback)</label>
                    <input
                      value={String(selectedNode.config.fallbackA ?? '')}
                      onChange={(e) => setConfig({ fallbackA: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">B (fallback)</label>
                    <input
                      value={String(selectedNode.config.fallbackB ?? '')}
                      onChange={(e) => setConfig({ fallbackB: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Data: Time Window Condition */}
            {selectedNode.type === 'data.time_condition' && (() => {
              const allDays = [
                { id: 'mon', nb: 'Man', en: 'Mon' },
                { id: 'tue', nb: 'Tir', en: 'Tue' },
                { id: 'wed', nb: 'Ons', en: 'Wed' },
                { id: 'thu', nb: 'Tor', en: 'Thu' },
                { id: 'fri', nb: 'Fre', en: 'Fri' },
                { id: 'sat', nb: 'Lør', en: 'Sat' },
                { id: 'sun', nb: 'Søn', en: 'Sun' },
              ]
              const activeDays = Array.isArray(selectedNode.config.weekdays)
                ? (selectedNode.config.weekdays as string[])
                : allDays.map((d) => d.id)
              const toggleDay = (id: string) => {
                const next = activeDays.includes(id)
                  ? activeDays.filter((d) => d !== id)
                  : [...activeDays, id]
                if (next.length > 0) setConfig({ weekdays: next })
              }
              return (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">after (HH:MM)</label>
                      <input
                        type="time"
                        value={String(selectedNode.config.after ?? '19:00').slice(0, 5)}
                        onChange={(e) => setConfig({ after: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">before (HH:MM)</label>
                      <input
                        type="time"
                        value={String(selectedNode.config.before ?? '07:00').slice(0, 5)}
                        onChange={(e) => setConfig({ before: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-400">{t.vanaheimWeekdaysLabel}</div>
                    <div className="flex flex-wrap gap-1">
                      {allDays.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleDay(d.id)}
                          className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                            activeDays.includes(d.id)
                              ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-100'
                              : 'bg-slate-900 border border-slate-800 text-slate-500'
                          }`}
                        >
                          {lang === 'nb' ? d.nb : d.en}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )
            })()}

            {/* Data: Logic */}
            {selectedNode.type === 'data.logic' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Operator</label>
                <select
                  value={String(selectedNode.config.operator ?? 'and')}
                  onChange={(e) => setConfig({ operator: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono"
                >
                  <option value="and">AND</option>
                  <option value="or">OR</option>
                  <option value="not">NOT</option>
                </select>
              </div>
            )}

            {/* Data: Math */}
            {selectedNode.type === 'data.math' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Operator</label>
                  <select
                    value={String(selectedNode.config.operator ?? 'add')}
                    onChange={(e) => setConfig({ operator: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono"
                  >
                    <option value="add">A + B</option>
                    <option value="sub">A - B</option>
                    <option value="mul">A * B</option>
                    <option value="div">A / B</option>
                    <option value="round">round(A, B)</option>
                    <option value="min">min(A, B)</option>
                    <option value="max">max(A, B)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">A</label>
                    <input
                      value={String(selectedNode.config.fallbackA ?? '0')}
                      onChange={(e) => setConfig({ fallbackA: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">B</label>
                    <input
                      value={String(selectedNode.config.fallbackB ?? '1')}
                      onChange={(e) => setConfig({ fallbackB: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Data: Constant */}
            {selectedNode.type === 'data.constant' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Type</label>
                  <select
                    value={String(selectedNode.config.valueType ?? 'number')}
                    onChange={(e) => setConfig({ valueType: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                  >
                    <option value="number">number</option>
                    <option value="string">string</option>
                    <option value="boolean">boolean</option>
                    <option value="duration">duration</option>
                    <option value="entity">entity</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Value</label>
                  {selectedNode.config.valueType === 'boolean' ? (
                    <select
                      value={String(selectedNode.config.value ?? 'true')}
                      onChange={(e) => setConfig({ value: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono"
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  ) : (
                    <input
                      list={selectedNode.config.valueType === 'entity' ? entityDatalistId : undefined}
                      value={String(selectedNode.config.value ?? '')}
                      onChange={(e) => setConfig({ value: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  )}
                </div>
              </>
            )}

            {/* Action: Call Service (with quick visual controls + continue_on_error + response_variable) */}
            {selectedNode.type === 'action.call_service' && (() => {
              const actionName = String(selectedNode.config.action ?? '').trim()
              let parsedData: Record<string, unknown> = {}
              try {
                const p = JSON.parse(String(selectedNode.config.dataJson ?? '{}'))
                if (p && typeof p === 'object' && !Array.isArray(p)) parsedData = p as Record<string, unknown>
              } catch {
                parsedData = {}
              }
              const patchServiceData = (patch: Record<string, unknown>) => {
                onUpdateNode(selectedNode.id, (n) => {
                  let nextLabel = n.label
                  if (typeof patch.temperature === 'number' && nextLabel) {
                    nextLabel = nextLabel.replace(/·\s*\d+(?:\.\d+)?\s*°C\b/i, `· ${patch.temperature}°C`)
                  }
                  if (typeof patch.hvac_mode === 'string' && nextLabel) {
                    const prettyMode = patch.hvac_mode.charAt(0).toUpperCase() + patch.hvac_mode.slice(1)
                    nextLabel = nextLabel.replace(/·\s*(Heat|Off|Auto|Cool)\b/i, `· ${prettyMode}`)
                  }
                  return {
                    ...n,
                    label: nextLabel,
                    config: { ...n.config, dataJson: JSON.stringify({ ...parsedData, ...patch }) },
                  }
                })
              }
              return (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">action</label>
                    <input
                      list={serviceDatalistId}
                      value={String(selectedNode.config.action ?? '')}
                      placeholder="light.turn_on"
                      onChange={(e) => setConfig({ action: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">target.entity_id</label>
                    <input
                      list={entityDatalistId}
                      value={String(selectedNode.config.entity_id ?? '')}
                      placeholder="light.example"
                      onChange={(e) => {
                        const nextId = e.target.value
                        const prevId = String(selectedNode.config.entity_id ?? '').trim()
                        const prevName = prevId ? String(states[prevId]?.attributes?.friendly_name ?? '').trim() : ''
                        const nextName = nextId.trim() ? String(states[nextId.trim()]?.attributes?.friendly_name ?? '').trim() : ''
                        onUpdateNode(selectedNode.id, (n) => {
                          let nextLabel = n.label
                          if (nextName && prevName && nextLabel && nextLabel.startsWith(prevName)) {
                            nextLabel = `${nextName}${nextLabel.slice(prevName.length)}`
                          }
                          return {
                            ...n,
                            label: nextLabel,
                            config: { ...n.config, entity_id: nextId },
                          }
                        })
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                    {(() => {
                      const curId = String(selectedNode.config.entity_id ?? '').trim()
                      if (!curId) return null
                      const ent = states[curId]
                      if (!ent) {
                        return (
                          <div className="mt-1 text-[10px] text-amber-300">
                            {t.vanaheim.targetEntityUnknown}
                          </div>
                        )
                      }
                      const friendly = String(ent.attributes?.friendly_name ?? curId).trim()
                      return (
                        <div className="mt-1 text-[10px] text-cyan-300 truncate">
                          → {friendly} ({ent.state})
                        </div>
                      )
                    })()}
                  </div>

                  {/* Quick visual editor for Climate temperature */}
                  {actionName === 'climate.set_temperature' && (
                    <div className="p-2.5 rounded-xl bg-orange-950/30 border border-orange-500/35 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-orange-200">
                          {t.vanaheimQuickTempLabel}
                        </span>
                        <input
                          type="number"
                          step={0.5}
                          min={5}
                          max={35}
                          value={typeof parsedData.temperature === 'number' ? parsedData.temperature : 21}
                          onChange={(e) => {
                            const val = Number(e.target.value)
                            if (Number.isFinite(val)) patchServiceData({ temperature: val })
                          }}
                          className="w-20 px-2 py-1 rounded bg-slate-950 border border-orange-400/40 text-right font-mono text-orange-100"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[10, 16, 19, 21, 23].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            onClick={() => patchServiceData({ temperature: deg })}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                              parsedData.temperature === deg
                                ? 'bg-orange-500 text-slate-950'
                                : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
                            }`}
                          >
                            {deg}°C
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick visual editor for Climate HVAC mode */}
                  {actionName === 'climate.set_hvac_mode' && (
                    <div className="p-2.5 rounded-xl bg-orange-950/30 border border-orange-500/35 space-y-1.5">
                      <div className="text-[11px] font-semibold text-orange-200">{t.vanaheimQuickHvacLabel}</div>
                      <div className="grid grid-cols-4 gap-1">
                        {(['heat', 'off', 'auto', 'cool'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => patchServiceData({ hvac_mode: m })}
                            className={`py-1 rounded text-[10px] font-semibold cursor-pointer ${
                              parsedData.hvac_mode === m
                                ? 'bg-orange-500 text-slate-950'
                                : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick visual editor for Light brightness */}
                  {actionName === 'light.turn_on' && (
                    <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/35 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-amber-200">
                        <span>{t.vanaheimQuickBrightnessLabel}</span>
                        <span className="font-mono tabular-nums">
                          {typeof parsedData.brightness_pct === 'number' ? `${parsedData.brightness_pct}%` : '—'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        step={5}
                        value={typeof parsedData.brightness_pct === 'number' ? parsedData.brightness_pct : 80}
                        onChange={(e) => patchServiceData({ brightness_pct: Number(e.target.value) })}
                        className="w-full accent-amber-400"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">data (JSON)</label>
                    <textarea
                      rows={3}
                      value={String(selectedNode.config.dataJson ?? '{}')}
                      onChange={(e) => setConfig({ dataJson: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div className="pt-2 border-t border-slate-800/80 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {t.vanaheimErrorHandling}
                    </div>
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedNode.config.continueOnError === true}
                        onChange={(e) => setConfig({ continueOnError: e.target.checked })}
                        className="accent-emerald-400"
                      />
                      <span>continue_on_error</span>
                    </label>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        response_variable
                      </label>
                      <input
                        value={String(selectedNode.config.responseVariable ?? '')}
                        placeholder="service_result"
                        onChange={(e) => setConfig({ responseVariable: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </>
              )
            })()}

            {/* Action: Delay */}
            {selectedNode.type === 'action.delay' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">delay (HH:MM:SS)</label>
                <input
                  value={String(selectedNode.config.duration ?? '00:00:30')}
                  onChange={(e) => setConfig({ duration: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

            {/* Action: Stop */}
            {selectedNode.type === 'action.stop' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">stop reason</label>
                  <input
                    value={String(selectedNode.config.reason ?? '')}
                    onChange={(e) => setConfig({ reason: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 text-[11px]"
                  />
                </div>
                <label className="flex items-center gap-2 text-rose-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedNode.config.isError === true}
                    onChange={(e) => setConfig({ isError: e.target.checked })}
                    className="accent-rose-500"
                  />
                  <span>error: true ({t.vanaheimStopAsError})</span>
                </label>
              </>
            )}

            {/* Macro Call */}
            {selectedNode.type === 'macro.call' && (() => {
              const macros = graph.macros ?? []
              const macroId = String(selectedNode.config.macroId ?? '')
              const activeMacro = macros.find((m) => m.id === macroId)
              const paramValues =
                selectedNode.config.paramValues && typeof selectedNode.config.paramValues === 'object'
                  ? (selectedNode.config.paramValues as Record<string, string>)
                  : {}
              return (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      {t.vanaheimSelectMacro}
                    </label>
                    <select
                      value={macroId}
                      onChange={(e) => setConfig({ macroId: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                    >
                      <option value="">—</option>
                      {macros.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activeMacro && onOpenMacroEditor && (
                    <button
                      type="button"
                      onClick={() => onOpenMacroEditor(activeMacro.id)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Boxes className="w-3.5 h-3.5" />
                      <span>{t.vanaheimEditMacroSubgraph}</span>
                    </button>
                  )}

                  {activeMacro && activeMacro.inputs.filter((p) => p.type !== 'exec').length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-800/80">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t.vanaheimMacroInputs}
                      </div>
                      {activeMacro.inputs
                        .filter((p) => p.type !== 'exec')
                        .map((pin) => (
                          <div key={pin.id}>
                            <label className="block text-[11px] font-medium text-slate-400 mb-1">
                              {lang === 'nb' ? pin.labelNb : pin.labelEn} ({pin.type})
                            </label>
                            <input
                              list={pin.type === 'entity' ? entityDatalistId : undefined}
                              value={String(paramValues[pin.id] ?? '')}
                              onChange={(e) =>
                                setConfig({
                                  paramValues: { ...paramValues, [pin.id]: e.target.value },
                                })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )
            })()}

            {/* Raw YAML node */}
            {selectedNode.type === 'raw.yaml' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {t.vanaheimRawRole}
                  </label>
                  <select
                    value={String(selectedNode.config.role ?? 'action')}
                    onChange={(e) => setConfig({ role: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100"
                  >
                    <option value="trigger">trigger</option>
                    <option value="condition">condition</option>
                    <option value="action">action</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">YAML</label>
                  <textarea
                    rows={8}
                    spellCheck={false}
                    value={String(selectedNode.config.raw ?? '')}
                    onChange={(e) => setConfig({ raw: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700/80 text-amber-100 font-mono text-[11px] leading-relaxed"
                  />
                </div>
              </>
            )}
          </div>
        ) : (
          /* PER-NODE YAML TAB (present on EVERY node) */
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={yamlOverrideEnabled}
                  onChange={(e) => toggleYamlOverride(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>{t.vanaheimOverrideRawYaml}</span>
              </label>

              <button
                type="button"
                onClick={copyNodeYaml}
                className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? t.vanaheimCopied : t.vanaheimCopy}</span>
              </button>
            </div>

            {yamlOverrideEnabled ? (
              <div className="space-y-2">
                <textarea
                  rows={12}
                  spellCheck={false}
                  value={yamlOverrideRaw}
                  onChange={(e) => updateYamlOverrideRaw(e.target.value)}
                  className={`w-full px-2.5 py-2 rounded-xl bg-slate-950 border font-mono text-[11px] leading-relaxed text-amber-100 focus:outline-none ${
                    nodeYaml?.overrideError
                      ? 'border-rose-500/70 focus:border-rose-400'
                      : 'border-amber-500/50 focus:border-amber-400'
                  }`}
                />
                {nodeYaml?.overrideError ? (
                  <div className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200 font-mono">
                    {nodeYaml.overrideError}
                  </div>
                ) : (
                  <div className="text-[11px] text-emerald-300 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.vanaheimValidYaml}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={resetYamlOverride}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t.vanaheimResetToVisual}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-[11px] text-slate-400">{t.vanaheimGeneratedNodeYamlHint}</div>
                <pre className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-cyan-100 overflow-x-auto leading-relaxed whitespace-pre-wrap">
                  {nodeYaml?.generatedYaml || '# —'}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
