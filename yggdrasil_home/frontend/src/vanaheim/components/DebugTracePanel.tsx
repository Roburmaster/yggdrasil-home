import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import type {
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HAEntityState,
} from '../../types/ha'
import { getNodeDefinition } from '../nodes/registry'
import { formatVirtualClock, type SimulationResult } from '../simulator/simulateGraph'
import type { CompiledGraphResult, VanaheimGraph } from '../types/graph'

interface DebugTracePanelProps {
  mode: 'sim' | 'trace'
  onChangeMode: (mode: 'sim' | 'trace') => void
  onClose: () => void
  graph: VanaheimGraph
  compiled: CompiledGraphResult
  states: Record<string, HAEntityState>
  haConnected: boolean
  // Simulator controls
  selectedTriggerId: string
  onSelectTriggerId: (id: string) => void
  entityOverrides: Record<string, string>
  onChangeOverride: (entityId: string, value: string) => void
  waitOutcome: 'triggered' | 'timeout'
  onChangeWaitOutcome: (val: 'triggered' | 'timeout') => void
  simulateServiceError: boolean
  onChangeSimulateServiceError: (val: boolean) => void
  simulation: SimulationResult | null
  activeStepIndex: number
  isPlaying: boolean
  onRunSimulation: () => void
  onTogglePlay: () => void
  onSelectStep: (idx: number) => void
  onClearSimulation: () => void
  onFocusNode: (nodeId: string) => void
  // HA Trace controls
  fetchAutomationTraces?: (itemId?: string) => Promise<HAAutomationTraceSummary[]>
  fetchAutomationTraceDetail?: (itemId: string, runId: string) => Promise<HAAutomationTraceDetail | null>
  activeTraceDetail: HAAutomationTraceDetail | null
  onSelectTraceDetail: (detail: HAAutomationTraceDetail | null) => void
}

export function DebugTracePanel({
  mode,
  onChangeMode,
  onClose,
  graph,
  compiled,
  states,
  haConnected,
  selectedTriggerId,
  onSelectTriggerId,
  entityOverrides,
  onChangeOverride,
  waitOutcome,
  onChangeWaitOutcome,
  simulateServiceError,
  onChangeSimulateServiceError,
  simulation,
  activeStepIndex,
  isPlaying,
  onRunSimulation,
  onTogglePlay,
  onSelectStep,
  onClearSimulation,
  onFocusNode,
  fetchAutomationTraces,
  fetchAutomationTraceDetail,
  activeTraceDetail,
  onSelectTraceDetail,
}: DebugTracePanelProps) {
  const { lang, t } = useLanguage()

  const triggers = useMemo(
    () =>
      graph.nodes.filter((n) => {
        if (n.disabled) return false
        const def = getNodeDefinition(n.type)
        return def?.category === 'trigger' || (n.type === 'raw.yaml' && n.config.role === 'trigger')
      }),
    [graph.nodes]
  )

  // Collect all unique entity_ids referenced anywhere in the graph for quick mocking
  const referencedEntities = useMemo(() => {
    const ids = new Set<string>()
    for (const node of graph.nodes) {
      const eid = String(node.config.entity_id ?? '').trim()
      if (eid) ids.add(eid)
    }
    return Array.from(ids).sort()
  }, [graph.nodes])

  // HA Automations discovered in live HA states
  const haAutomations = useMemo(() => {
    return Object.values(states)
      .filter((e) => e.entity_id.startsWith('automation.'))
      .map((e) => ({
        entityId: e.entity_id,
        itemId: String(e.attributes.id ?? ''),
        name: String(e.attributes.friendly_name ?? e.entity_id),
        lastTriggered: String(e.attributes.last_triggered ?? ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [states])

  const [selectedAutoItemId, setSelectedAutoItemId] = useState<string>(() => {
    const aliasLower = (graph.automation.alias || graph.name).trim().toLowerCase()
    const match = haAutomations.find((a) => a.name.toLowerCase() === aliasLower && a.itemId)
    return match?.itemId ?? haAutomations.find((a) => a.itemId)?.itemId ?? ''
  })
  const [traces, setTraces] = useState<HAAutomationTraceSummary[]>([])
  const [traceLoading, setTraceLoading] = useState(false)
  const [traceError, setTraceError] = useState<string | null>(null)

  const handleLoadTraces = async () => {
    if (!fetchAutomationTraces || !haConnected) return
    setTraceLoading(true)
    setTraceError(null)
    try {
      const list = await fetchAutomationTraces(selectedAutoItemId || undefined)
      const sorted = [...list].sort((a, b) =>
        (b.timestamp?.start ?? '').localeCompare(a.timestamp?.start ?? '')
      )
      setTraces(sorted)
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : t.vanaheimTraceLoadError)
    } finally {
      setTraceLoading(false)
    }
  }

  const handleInspectTrace = async (summary: HAAutomationTraceSummary) => {
    if (!fetchAutomationTraceDetail) return
    setTraceLoading(true)
    setTraceError(null)
    try {
      const detail = await fetchAutomationTraceDetail(summary.item_id, summary.run_id)
      onSelectTraceDetail(detail)
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : t.vanaheimTraceLoadError)
    } finally {
      setTraceLoading(false)
    }
  }

  const traceEntries = useMemo(() => {
    if (!activeTraceDetail?.trace) return []
    const rows: Array<{
      path: string
      nodeId?: string
      timestamp: string
      error?: string
      changedVars?: Record<string, unknown>
    }> = []
    for (const [pathKey, stepList] of Object.entries(activeTraceDetail.trace)) {
      const last = Array.isArray(stepList) ? stepList[stepList.length - 1] : undefined
      if (!last) continue
      rows.push({
        path: pathKey,
        nodeId: compiled.tracePathToNodeId[pathKey],
        timestamp: last.timestamp,
        error: last.error,
        changedVars: last.changed_variables,
      })
    }
    return rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  }, [activeTraceDetail, compiled.tracePathToNodeId])

  const currentSimStep =
    simulation && activeStepIndex >= 0 && activeStepIndex < simulation.steps.length
      ? simulation.steps[activeStepIndex]
      : null

  return (
    <div className="border-t border-slate-800/90 bg-slate-950/95 flex flex-col h-[290px]">
      {/* Header tabs */}
      <div className="px-3.5 py-2 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeMode('sim')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer ${
              mode === 'sim'
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{t.vanaheimSimTitle}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('trace')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer ${
              mode === 'trace'
                ? 'bg-violet-500/15 border-violet-400/50 text-violet-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{t.vanaheimTraceTitle}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === 'sim' && (
            <>
              <button
                type="button"
                onClick={onRunSimulation}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{t.vanaheimSimRun}</span>
              </button>
              {simulation && simulation.steps.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-emerald-400 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5 text-amber-300" /> : <Play className="w-3.5 h-3.5 text-emerald-300" />}
                    <span>{isPlaying ? t.vanaheimSimPause : t.vanaheimSimPlay}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectStep(Math.max(0, activeStepIndex - 1))}
                    disabled={activeStepIndex <= 0}
                    className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-300 tabular-nums px-1">
                    {activeStepIndex + 1}/{simulation.steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectStep(Math.min(simulation.steps.length - 1, activeStepIndex + 1))}
                    disabled={activeStepIndex >= simulation.steps.length - 1}
                    className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onClearSimulation}
                    title={t.vanaheimSimReset}
                    className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </>
          )}

          {mode === 'trace' && activeTraceDetail && (
            <button
              type="button"
              onClick={() => onSelectTraceDetail(null)}
              className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-[11px] cursor-pointer"
            >
              {t.vanaheimTraceClear}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      {mode === 'sim' ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 text-xs">
          {/* Left: Simulation inputs & entity overrides */}
          <div className="p-3 border-r border-slate-800/80 overflow-y-auto space-y-2.5 bg-slate-950/60">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  {t.vanaheimSimTrigger}
                </label>
                <select
                  value={selectedTriggerId}
                  onChange={(e) => onSelectTriggerId(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-100"
                >
                  {triggers.length === 0 && <option value="">—</option>}
                  {triggers.flatMap((tr) =>
                    tr.type === 'trigger.schedule'
                      ? [
                          <option key={`${tr.id}:start`} value={`${tr.id}:start`}>
                            {tr.label || tr.id} · Start ({String(tr.config.startAt ?? '').slice(0, 5)})
                          </option>,
                          <option key={`${tr.id}:end`} value={`${tr.id}:end`}>
                            {tr.label || tr.id} · {lang === 'nb' ? 'Slutt' : 'End'} ({String(tr.config.endAt ?? '').slice(0, 5)})
                          </option>,
                        ]
                      : [
                          <option key={tr.id} value={tr.id}>
                            {tr.label || tr.id}
                          </option>,
                        ]
                  )}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  {t.vanaheimSimWaitOutcome}
                </label>
                <select
                  value={waitOutcome}
                  onChange={(e) => onChangeWaitOutcome(e.target.value as 'triggered' | 'timeout')}
                  className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-100"
                >
                  <option value="triggered">{t.vanaheimSimWaitTriggered}</option>
                  <option value="timeout">{t.vanaheimSimWaitTimeout}</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={simulateServiceError}
                onChange={(e) => onChangeSimulateServiceError(e.target.checked)}
                className="accent-rose-500"
              />
              <span>{t.vanaheimSimForceError}</span>
            </label>

            {referencedEntities.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {t.vanaheimSimEntityOverrides}
                </div>
                {referencedEntities.map((eid) => {
                  const liveState = states[eid]?.state
                  return (
                    <div key={eid} className="grid grid-cols-[1fr_90px] gap-1.5 items-center">
                      <span className="font-mono text-[10px] text-slate-300 truncate" title={eid}>
                        {eid}
                      </span>
                      <input
                        type="text"
                        value={entityOverrides[eid] ?? ''}
                        placeholder={liveState ?? 'mock'}
                        onChange={(e) => onChangeOverride(eid, e.target.value)}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-emerald-200 placeholder:text-slate-500"
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right: Timeline & variables */}
          <div className="lg:col-span-2 flex flex-col min-h-0">
            {!simulation ? (
              <div className="flex-1 flex items-center justify-center p-4 text-slate-400 text-xs text-center">
                {t.vanaheimSimIdleHint}
              </div>
            ) : (
              <>
                <div className="px-3 py-1.5 bg-slate-900/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    {simulation.stoppedWithError ? (
                      <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {t.vanaheimSimEndedError}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t.vanaheimSimCompleted}
                      </span>
                    )}
                    <span className="text-slate-400">· {simulation.steps.length} steg</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{formatVirtualClock(simulation.totalVirtualTimeSec)}</span>
                  </div>
                </div>

                <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3">
                  <div className="md:col-span-2 overflow-y-auto p-2 space-y-1 border-r border-slate-800/70">
                    {simulation.steps.map((step) => {
                      const isCurrent = step.stepIndex === activeStepIndex
                      const mainNodeId = step.nodeId.includes(':') ? undefined : step.nodeId
                      return (
                        <button
                          key={step.stepIndex}
                          type="button"
                          onClick={() => {
                            onSelectStep(step.stepIndex)
                            if (mainNodeId) onFocusNode(mainNodeId)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${
                            isCurrent
                              ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                              : step.status === 'error'
                                ? 'bg-rose-950/40 border-rose-500/35 text-rose-200 hover:bg-rose-950/60'
                                : 'bg-slate-900/50 border-slate-800/80 text-slate-300 hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-500 tabular-nums w-5">
                              #{step.stepIndex + 1}
                            </span>
                            <span className="font-semibold text-slate-100 shrink-0">{step.nodeLabel}</span>
                            <span className="text-slate-400 truncate">
                              {lang === 'nb' ? step.detailNb : step.detailEn}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                            {formatVirtualClock(step.virtualTimeSec)}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Step variable & service call inspector */}
                  <div className="overflow-y-auto p-2.5 bg-slate-950/60 space-y-2 text-[11px]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {t.vanaheimSimStepInspector}
                    </div>
                    {currentSimStep ? (
                      <>
                        {currentSimStep.serviceCall && (
                          <div className="p-2 rounded-lg bg-cyan-950/40 border border-cyan-500/30 font-mono text-[10px] text-cyan-100 space-y-0.5">
                            <div className="font-bold">{currentSimStep.serviceCall.action}</div>
                            {currentSimStep.serviceCall.target && (
                              <div className="text-cyan-300">target: {currentSimStep.serviceCall.target}</div>
                            )}
                            {currentSimStep.serviceCall.data &&
                              Object.keys(currentSimStep.serviceCall.data).length > 0 && (
                                <pre className="text-[10px] text-slate-300 whitespace-pre-wrap">
                                  {JSON.stringify(currentSimStep.serviceCall.data, null, 2)}
                                </pre>
                              )}
                          </div>
                        )}
                        <div className="space-y-1">
                          <div className="text-[10px] text-slate-400">{t.vanaheimVariablesTitle}</div>
                          {Object.keys(currentSimStep.variablesSnapshot).length === 0 ? (
                            <div className="text-slate-500 font-mono text-[10px]">—</div>
                          ) : (
                            <pre className="p-2 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[10px] text-fuchsia-200 overflow-x-auto">
                              {JSON.stringify(currentSimStep.variablesSnapshot, null, 2)}
                            </pre>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="text-slate-500">—</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Live HA Trace tab */
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 text-xs">
          <div className="p-3 border-r border-slate-800/80 overflow-y-auto space-y-2.5 bg-slate-950/60">
            {!haConnected ? (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/35 text-amber-200 text-[11px] leading-relaxed">
                {t.vanaheimTraceNeedsLiveHa}
              </div>
            ) : (
              <>
                <div className="flex gap-1.5">
                  <select
                    value={selectedAutoItemId}
                    onChange={(e) => setSelectedAutoItemId(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-100"
                  >
                    <option value="">{t.vanaheimTraceAllAutomations}</option>
                    {haAutomations
                      .filter((a) => a.itemId)
                      .map((a) => (
                        <option key={a.entityId} value={a.itemId}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleLoadTraces()}
                    disabled={traceLoading}
                    className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${traceLoading ? 'animate-spin' : ''}`} />
                    <span>{t.vanaheimTraceFetch}</span>
                  </button>
                </div>

                {traceError && (
                  <div className="p-2 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[11px]">
                    {traceError}
                  </div>
                )}

                <div className="space-y-1">
                  {traces.length === 0 ? (
                    <div className="text-[11px] text-slate-500 py-2">{t.vanaheimTraceEmpty}</div>
                  ) : (
                    traces.slice(0, 15).map((tr) => {
                      const active = activeTraceDetail?.run_id === tr.run_id && activeTraceDetail?.item_id === tr.item_id
                      return (
                        <button
                          key={`${tr.item_id}-${tr.run_id}`}
                          type="button"
                          onClick={() => void handleInspectTrace(tr)}
                          className={`w-full text-left p-2 rounded-lg border text-[11px] transition cursor-pointer ${
                            active
                              ? 'bg-violet-500/20 border-violet-400/60 text-white'
                              : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[10px] text-violet-200 truncate">
                              {new Date(tr.timestamp.start).toLocaleString()}
                            </span>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-semibold ${
                                tr.error
                                  ? 'bg-rose-500/25 text-rose-200'
                                  : 'bg-emerald-500/20 text-emerald-300'
                              }`}
                            >
                              {tr.script_execution ?? tr.state}
                            </span>
                          </div>
                          {tr.trigger && (
                            <div className="text-[10px] text-slate-400 truncate mt-0.5">{tr.trigger}</div>
                          )}
                        </button>
                      )
                    })
                  )}
                </div>
              </>
            )}
          </div>

          <div className="lg:col-span-2 overflow-y-auto p-3 space-y-1.5">
            {!activeTraceDetail ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs text-center">
                {t.vanaheimTraceSelectHint}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                  <div className="text-xs font-semibold text-violet-200">
                    run_id: <span className="font-mono text-slate-300">{activeTraceDetail.run_id}</span>
                  </div>
                  {activeTraceDetail.error && (
                    <span className="text-[11px] text-rose-300">{activeTraceDetail.error}</span>
                  )}
                </div>
                {traceEntries.map((entry, idx) => (
                  <button
                    key={`${entry.path}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (entry.nodeId) onFocusNode(entry.nodeId)
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                      entry.nodeId
                        ? 'bg-violet-500/10 border-violet-500/35 text-slate-100 hover:bg-violet-500/20 cursor-pointer'
                        : 'bg-slate-900/50 border-slate-800/80 text-slate-400 cursor-default'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] text-violet-300 shrink-0">{entry.path}</span>
                      {entry.nodeId && (
                        <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] shrink-0">
                          → {entry.nodeId}
                        </span>
                      )}
                      {entry.error && <span className="text-rose-300 truncate">{entry.error}</span>}
                    </div>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
