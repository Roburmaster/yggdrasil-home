import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Power,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { HAEntityState } from '../../types/ha'
import { useLanguage } from '../../i18n/LanguageContext'
import { getNodeDefinition } from '../nodes/registry'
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
        {/* Node diagnostics */}
        {nodeDiagnostics.length > 0 && (
          <div className="space-y-1.5">
            {nodeDiagnostics.map((d, idx) => (
              <div
                key={`${d.code}-${idx}`}
                className={`p-2 rounded-lg border text-[11px] flex items-start gap-1.5 ${
                  d.severity === 'error'
                    ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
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
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px] focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">from</label>
                    <input
                      value={String(selectedNode.config.from ?? '')}
                      placeholder="(valgfri)"
                      onChange={(e) => setConfig({ from: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">to</label>
                    <input
                      value={String(selectedNode.config.to ?? '')}
                      placeholder="on"
                      onChange={(e) => setConfig({ to: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    for (HH:MM:SS)
                  </label>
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
              </>
            )}

            {/* Trigger: Time */}
            {selectedNode.type === 'trigger.time' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">at (HH:MM:SS)</label>
                <input
                  value={String(selectedNode.config.at ?? '07:00:00')}
                  onChange={(e) => setConfig({ at: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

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
                    placeholder="(valgfri)"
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
                    <option value="==">== (lik)</option>
                    <option value="!=">!= (ulik)</option>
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
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Verdi / Value</label>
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

            {/* Action: Call Service */}
            {selectedNode.type === 'action.call_service' && (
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
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    target.entity_id
                  </label>
                  <input
                    list={entityDatalistId}
                    value={String(selectedNode.config.entity_id ?? '')}
                    placeholder="light.example"
                    onChange={(e) => setConfig({ entity_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">data (JSON)</label>
                  <textarea
                    rows={4}
                    value={String(selectedNode.config.dataJson ?? '{}')}
                    onChange={(e) => setConfig({ dataJson: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                  />
                </div>
              </>
            )}

            {/* Action: Delay */}
            {selectedNode.type === 'action.delay' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  delay (HH:MM:SS)
                </label>
                <input
                  value={String(selectedNode.config.duration ?? '00:00:30')}
                  onChange={(e) => setConfig({ duration: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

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
