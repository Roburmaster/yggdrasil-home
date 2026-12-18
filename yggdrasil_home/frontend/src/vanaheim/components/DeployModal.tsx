import { useEffect, useMemo, useState } from 'react'
import { stringify } from 'yaml'
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Power,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import type { HAEntityState } from '../../types/ha'
import type { CompiledGraphResult, VanaheimGraph } from '../types/graph'
import {
  VanaheimApiError,
  createGraphSnapshot,
  deployAutomationToHa,
  getDeployedAutomation,
  listGraphSnapshots,
  readGraphSnapshot,
  undeployAutomationFromHa,
  type DeployedAutomationInfo,
  type VanaheimSnapshotMeta,
} from '../services/vanaheimApi'

interface DiffLine {
  kind: 'same' | 'add' | 'remove'
  text: string
}

const HA_TOP_KEY_ORDER = ['id', 'alias', 'description', 'triggers', 'conditions', 'actions', 'mode', 'max', 'variables'] as const

export function normalizeAutomationForDiff(raw: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {}
  const keys = [
    ...HA_TOP_KEY_ORDER.filter((k) => k in raw),
    ...Object.keys(raw).filter((k) => !(HA_TOP_KEY_ORDER as readonly string[]).includes(k)).sort(),
  ]
  for (const key of keys) {
    const val = raw[key]
    if (val === undefined) continue
    if (key === 'description' && typeof val === 'string' && val.trim() === '') continue
    if (key === 'conditions' && Array.isArray(val) && val.length === 0) continue
    cleaned[key] = val
  }
  return cleaned
}

function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const before = beforeText ? beforeText.replace(/\r\n/g, '\n').split('\n') : []
  const after = afterText ? afterText.replace(/\r\n/g, '\n').split('\n') : []
  if (before.length === 0) return after.map((text) => ({ kind: 'add', text }))
  if (after.length === 0) return before.map((text) => ({ kind: 'remove', text }))

  // Classic LCS DP bounded safely for typical automation YAML (< 1500 lines)
  const m = before.length
  const n = after.length
  if (m * n > 250000) {
    return [
      ...before.map((text) => ({ kind: 'remove' as const, text })),
      ...after.map((text) => ({ kind: 'add' as const, text })),
    ]
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = before[i] === after[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (before[i] === after[j]) {
      out.push({ kind: 'same', text: before[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'remove', text: before[i] })
      i++
    } else {
      out.push({ kind: 'add', text: after[j] })
      j++
    }
  }
  while (i < m) out.push({ kind: 'remove', text: before[i++] })
  while (j < n) out.push({ kind: 'add', text: after[j++] })
  return out
}

export interface DeployModalProps {
  graph: VanaheimGraph
  compiled: CompiledGraphResult
  dirty: boolean
  canDeploy: boolean
  deployedEntity?: HAEntityState | null
  onSaveBeforeDeploy: () => Promise<boolean>
  onRestoreGraph: (restored: VanaheimGraph) => void
  onToggleHaEntity?: (entityId: string, enable: boolean) => Promise<void>
  onDeployedConfigChange?: (config: Record<string, unknown> | null) => void
  onClose: () => void
}

export function DeployModal({
  graph,
  compiled,
  dirty,
  canDeploy,
  deployedEntity,
  onSaveBeforeDeploy,
  onRestoreGraph,
  onToggleHaEntity,
  onDeployedConfigChange,
  onClose,
}: DeployModalProps) {
  const { t, lang, locale } = useLanguage()
  const vt = t.vanaheim

  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deployInfo, setDeployInfo] = useState<DeployedAutomationInfo | null>(null)
  const [snapshots, setSnapshots] = useState<VanaheimSnapshotMeta[]>([])
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const automationId = `vanaheim_${graph.id}`

  const loadState = async () => {
    setLoading(true)
    setStatusMsg(null)
    try {
      const [dep, snaps] = await Promise.all([
        canDeploy ? getDeployedAutomation(graph.id).catch(() => null) : Promise.resolve(null),
        listGraphSnapshots(graph.id).catch(() => []),
      ])
      setDeployInfo(dep)
      setSnapshots(snaps)
      if (onDeployedConfigChange && dep) {
        onDeployedConfigChange(dep.deployed ? dep.config ?? null : null)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadState()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph.id, canDeploy])

  const currentHaYaml = useMemo(() => {
    if (!deployInfo?.deployed || !deployInfo.config) return ''
    try {
      return stringify(normalizeAutomationForDiff(deployInfo.config), { indent: 2, lineWidth: 100 }).trim()
    } catch {
      return ''
    }
  }, [deployInfo])

  const targetPayloadYaml = useMemo(() => {
    try {
      return stringify(
        normalizeAutomationForDiff({ id: automationId, ...compiled.automationObject }),
        { indent: 2, lineWidth: 100 }
      ).trim()
    } catch {
      return compiled.yaml.trim()
    }
  }, [automationId, compiled.automationObject, compiled.yaml])

  const diffLines = useMemo(() => computeLineDiff(currentHaYaml, targetPayloadYaml), [currentHaYaml, targetPayloadYaml])
  const hasChanges = useMemo(() => diffLines.some((l) => l.kind !== 'same'), [diffLines])

  const errors = useMemo(() => compiled.diagnostics.filter((d) => d.severity === 'error'), [compiled.diagnostics])

  const handleDeploy = async () => {
    if (!canDeploy || errors.length > 0) return
    setBusy(true)
    setStatusMsg(null)
    try {
      if (dirty) {
        const saved = await onSaveBeforeDeploy()
        if (!saved) {
          setStatusMsg({ kind: 'err', text: vt.deploySaveFirstFailed })
          return
        }
      }
      await deployAutomationToHa(graph.id, compiled.automationObject)
      await loadState()
      setStatusMsg({ kind: 'ok', text: vt.deploySuccess(automationId) })
    } catch (err) {
      const detail = err instanceof VanaheimApiError ? err.detail ?? err.code : ''
      setStatusMsg({
        kind: 'err',
        text: detail ? `${vt.deployFailed}: ${detail}` : vt.deployFailed,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleUndeploy = async () => {
    if (!canDeploy) return
    setBusy(true)
    setStatusMsg(null)
    try {
      await undeployAutomationFromHa(graph.id)
      setConfirmRemove(false)
      await loadState()
      setStatusMsg({ kind: 'ok', text: vt.undeploySuccess(automationId) })
    } catch (err) {
      const detail = err instanceof VanaheimApiError ? err.detail ?? err.code : ''
      setStatusMsg({
        kind: 'err',
        text: detail ? `${vt.undeployFailed}: ${detail}` : vt.undeployFailed,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleManualSnapshot = async () => {
    setBusy(true)
    setStatusMsg(null)
    try {
      if (dirty) {
        const saved = await onSaveBeforeDeploy()
        if (!saved) return
      }
      await createGraphSnapshot(graph.id, 'manual')
      setSnapshots(await listGraphSnapshots(graph.id))
      setStatusMsg({ kind: 'ok', text: vt.snapshotCreated })
    } catch {
      setStatusMsg({ kind: 'err', text: vt.snapshotFailed })
    } finally {
      setBusy(false)
    }
  }

  const handleRestoreSnapshot = async (snapId: string) => {
    setBusy(true)
    setStatusMsg(null)
    try {
      const snap = await readGraphSnapshot(graph.id, snapId)
      onRestoreGraph(snap.graph)
      setStatusMsg({ kind: 'ok', text: vt.snapshotRestored })
    } catch {
      setStatusMsg({ kind: 'err', text: vt.snapshotFailed })
    } finally {
      setBusy(false)
    }
  }

  const isDeployed = Boolean(deployInfo?.deployed || deployedEntity)
  const isSynced = isDeployed && !hasChanges && !dirty

  const isHaOn = deployedEntity?.state === 'on'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 bg-slate-900/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <Rocket className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">{vt.deployModalTitle}</h2>
              <p className="text-[11px] text-slate-400 font-mono truncate">
                ID: <span className="text-cyan-300">{automationId}</span>
                {deployedEntity ? ` · ${deployedEntity.entity_id}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Live Status Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <div className="flex items-center gap-2.5">
              {loading ? (
                <RefreshCw className="w-4 h-4 text-slate-400 animate-spin" />
              ) : deployInfo?.deployed || deployedEntity ? (
                <CheckCircle2 className={`w-4 h-4 ${isHaOn ? 'text-emerald-400' : 'text-amber-400'}`} />
              ) : (
                <ShieldCheck className="w-4 h-4 text-slate-400" />
              )}
              <div>
                <div className="text-xs font-semibold text-white">
                  {loading
                    ? vt.deployChecking
                    : deployInfo?.deployed || deployedEntity
                      ? isHaOn
                        ? vt.deployStatusActive
                        : vt.deployStatusDisabled
                      : vt.deployStatusNotDeployed}
                </div>
                <div className="text-[11px] text-slate-400">{vt.deployScopeNote}</div>
              </div>
            </div>
            {deployedEntity && onToggleHaEntity && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onToggleHaEntity(deployedEntity.entity_id, !isHaOn)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50 ${
                  isHaOn
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {isHaOn ? vt.deployTurnOffHa : vt.deployTurnOnHa}
              </button>
            )}
          </div>

          {!canDeploy && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{vt.deployIngressOnly}</span>
            </div>
          )}

          {errors.length > 0 && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                {vt.deployBlockedByErrors}
              </div>
              {errors.map((err, i) => (
                <div key={i} className="text-[11px] text-rose-300">
                  • {lang === 'nb' ? err.messageNb : err.messageEn}
                </div>
              ))}
            </div>
          )}

          {statusMsg && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-2.5 text-xs ${
                statusMsg.kind === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {/* Preflight YAML Diff */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                {vt.deployDiffTitle}
              </h3>
              <span className="text-[11px] text-slate-400">
                {!deployInfo?.deployed
                  ? vt.deployDiffNew
                  : hasChanges
                    ? vt.deployDiffChanged
                    : vt.deployDiffIdentical}
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 max-h-64 overflow-auto font-mono text-[11px] leading-5 p-2">
              {diffLines.map((line, idx) => (
                <div
                  key={idx}
                  className={
                    line.kind === 'add'
                      ? 'bg-emerald-500/15 text-emerald-200 px-2 rounded-xs'
                      : line.kind === 'remove'
                        ? 'bg-rose-500/15 text-rose-300 line-through px-2 rounded-xs'
                        : 'text-slate-400 px-2'
                  }
                >
                  <span className="inline-block w-4 select-none opacity-60">
                    {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                  </span>
                  {line.text || ' '}
                </div>
              ))}
            </div>
          </div>

          {/* Snapshots & Rollback */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <History className="w-3.5 h-3.5 text-cyan-400" />
                {vt.snapshotsTitle}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleManualSnapshot()}
                className="px-2.5 py-1 rounded-lg text-[11px] border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-400/50 cursor-pointer disabled:opacity-50"
              >
                {vt.snapshotCreateBtn}
              </button>
            </div>
            {snapshots.length === 0 ? (
              <p className="text-[11px] text-slate-500">{vt.snapshotsEmpty}</p>
            ) : (
              <div className="max-h-36 overflow-y-auto space-y-1">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/80 border border-slate-800/80 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="text-slate-200 font-medium">
                        {new Date(snap.createdAt).toLocaleString(locale)}
                      </span>
                      <span className="text-slate-500 ml-2">
                        {snap.reason === 'pre_deploy' ? vt.snapshotReasonPreDeploy : vt.snapshotReasonManual} · {snap.nodeCount}n
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRestoreSnapshot(snap.id)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {vt.snapshotRestoreBtn}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-800 bg-slate-900/70">
          <div>
            {canDeploy && (deployInfo?.deployed || deployedEntity) && (
              confirmRemove ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUndeploy()}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                  >
                    {vt.undeployConfirmBtn}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmRemove(false)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmRemove(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {vt.undeployBtn}
                </button>
              )
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              {vt.closeBtn}
            </button>
            <button
              type="button"
              disabled={!canDeploy || busy || errors.length > 0 || isSynced}
              onClick={() => void handleDeploy()}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition ${
                isSynced
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40'
              }`}
            >
              {isSynced ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Rocket className="w-3.5 h-3.5" />}
              {busy
                ? vt.deploying
                : isSynced
                  ? vt.deploySyncedBtn
                  : isDeployed
                    ? vt.deployUpdateBtn
                    : vt.deployActivateBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
