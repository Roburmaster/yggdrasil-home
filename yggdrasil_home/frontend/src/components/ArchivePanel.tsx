import { useEffect, useRef, useState } from 'react'
import { Archive, Check, ExternalLink, HardDrive, Lock, LockOpen, RefreshCw, RotateCcw, Save, Trash2, Upload } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import {
  archive,
  exportRows,
  historyRows,
  restoreProjectSnapshot,
  type ArchiveStatus,
  type EnergyRow,
  type EventRow,
} from '../services/archive'
import type {
  HABackupAgent,
  HABackupApi,
  HABackupConfig,
  HABackupDay,
  HABackupInfoResponse,
  HABackupRecurrence,
  HAEntityState,
} from '../types/ha'

const control = 'rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100 disabled:opacity-50'
const action = control + ' hover:border-cyan-400 cursor-pointer inline-flex items-center gap-1.5 transition'
const primaryAction = 'rounded-lg border border-sky-400/60 bg-sky-500/20 hover:bg-sky-500/30 px-3 py-2 text-sky-100 font-semibold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50 transition'
const dayMs = 86400000
const ALL_DAYS: HABackupDay[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const DASHBOARD_LOCAL_KEYS = [
  'yggdrasil_layout_v1',
  'yggdrasil_floorplan_v2',
  'yggdrasil_entity_bindings_v1',
  'strom_dashboard_lang_v1',
] as const

function download(name: string, body: unknown) {
  const csv = typeof body === 'string'
  const url = URL.createObjectURL(new Blob([csv ? body : JSON.stringify(body)], {
    type: csv ? 'text/csv;charset=utf-8' : 'application/json',
  }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

interface BackupDraft {
  recurrence: HABackupRecurrence
  days: HABackupDay[]
  timeMode: 'auto' | 'custom'
  timeValue: string
  retentionMode: 'copies' | 'days' | 'all'
  retentionValue: number
  includeDatabase: boolean
  includeAllAddons: boolean
  agentIds: string[]
  agentProtected: Record<string, boolean>
}

function configToDraft(cfg: HABackupConfig, agents: HABackupAgent[]): BackupDraft {
  const hasTime = Boolean(cfg.schedule.time)
  const retentionMode =
    cfg.retention.copies != null ? 'copies' : cfg.retention.days != null ? 'days' : 'all'
  const retentionValue = cfg.retention.copies ?? cfg.retention.days ?? 7
  const agentProtected: Record<string, boolean> = {}
  for (const ag of agents) {
    agentProtected[ag.agent_id] = cfg.agents[ag.agent_id]?.protected ?? Boolean(cfg.create_backup.password)
  }
  for (const [id, c] of Object.entries(cfg.agents)) {
    agentProtected[id] = c.protected
  }
  return {
    recurrence: cfg.schedule.recurrence,
    days: cfg.schedule.days.length ? [...cfg.schedule.days] : ['mon', 'wed', 'fri'],
    timeMode: hasTime ? 'custom' : 'auto',
    timeValue: cfg.schedule.time ? cfg.schedule.time.slice(0, 5) : '04:45',
    retentionMode,
    retentionValue,
    includeDatabase: cfg.create_backup.include_database,
    includeAllAddons: cfg.create_backup.include_all_addons,
    agentIds: [...cfg.create_backup.agent_ids],
    agentProtected,
  }
}

function formatBytesMb(bytes: number, locale: string) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  return (bytes / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 }) + ' MB'
}

function formatAgentLabel(agentId: string, agents: HABackupAgent[]) {
  const found = agents.find(a => a.agent_id === agentId)
  if (found?.name) return found.name
  if (agentId === 'hassio.local') return 'Home Assistant Local'
  return agentId
}

export default function ArchivePanel({
  states,
  start,
  haBackup,
}: {
  states: Record<string, HAEntityState>
  start?: () => Promise<void>
  haBackup?: HABackupApi
}) {
  const { t, locale } = useLanguage()
  const a = t.archive
  const [unavailable, setUnavailable] = useState(false)
  const [status, setStatus] = useState<ArchiveStatus>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [date, setDate] = useState(() => new Date(Date.now() - dayMs).toISOString().slice(0, 10))
  const [span, setSpan] = useState(3600000)

  // Live HA Backup Manager state (populated via HA Core WebSocket backup/* API)
  const [haConfig, setHaConfig] = useState<HABackupConfig | null>(null)
  const [haAgents, setHaAgents] = useState<HABackupAgent[]>([])
  const [haInfo, setHaInfo] = useState<HABackupInfoResponse | null>(null)
  const [haDraft, setHaDraft] = useState<BackupDraft | null>(null)
  const [haApiUnavailable, setHaApiUnavailable] = useState(false)
  const [haDirty, setHaDirty] = useState(false)

  const mountedRef = useRef(true)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const refreshArchive = async () => {
    const next = await archive<ArchiveStatus>('status')
    if (!mountedRef.current) return
    setStatus(next)
    setUnavailable(false)
  }

  const refreshHaBackup = async (preserveDraft = false) => {
    if (!haBackup) return
    try {
      const [cfg, agents, info] = await Promise.all([
        haBackup.getConfig(),
        haBackup.getAgents().catch(() => [] as HABackupAgent[]),
        haBackup.getInfo().catch(() => null),
      ])
      if (!mountedRef.current) return
      setHaConfig(cfg)
      setHaAgents(agents)
      setHaInfo(info)
      setHaApiUnavailable(false)
      if (!preserveDraft) {
        setHaDraft(configToDraft(cfg, agents))
        setHaDirty(false)
      }
    } catch {
      if (mountedRef.current) setHaApiUnavailable(true)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    const update = () => refreshArchive().catch(() => { if (mountedRef.current) setUnavailable(true) })
    void update()
    const timer = setInterval(update, 60000)
    return () => { mountedRef.current = false; clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!haBackup) {
      setHaConfig(null)
      setHaAgents([])
      setHaInfo(null)
      setHaDraft(null)
      setHaDirty(false)
      return
    }
    void refreshHaBackup(false)
  }, [haBackup])

  async function run(fn: () => Promise<void>, error: string = a.error) {
    setBusy(true)
    setMessage('')
    try { await fn() } catch { if (mountedRef.current) setMessage(error) }
    finally { if (mountedRef.current) setBusy(false) }
  }

  async function saveRows(csv: boolean) {
    const from = Date.parse(date + 'T00:00:00Z')
    const days = span === 10000 ? 1 : span === 60000 ? 7 : 31
    const rows = await historyRows<EnergyRow | EventRow>(from, from + days * dayMs, span)
    if (!rows.length) return setMessage(a.none)
    download(
      'yggdrasil-' + (span ? 'energy-' + span : 'events') + '-' + date + (csv ? '.csv' : '.json'),
      csv ? exportRows(rows) : rows
    )
  }

  function updateDraft(patch: Partial<BackupDraft>) {
    setHaDraft(prev => (prev ? { ...prev, ...patch } : prev))
    setHaDirty(true)
  }

  async function saveHaConfig() {
    if (!haBackup || !haDraft || !haConfig) return
    const hasPassword = Boolean(haConfig.create_backup.password)
    const agentsUpdate: Record<string, { protected?: boolean }> = {}
    for (const id of new Set([...haAgents.map(x => x.agent_id), ...Object.keys(haDraft.agentProtected)])) {
      agentsUpdate[id] = { protected: hasPassword ? Boolean(haDraft.agentProtected[id]) : false }
    }
    const clampedVal = Math.max(1, Math.min(365, Math.round(haDraft.retentionValue || 7)))
    await haBackup.updateConfig({
      automatic_backups_configured: haDraft.recurrence !== 'never',
      agents: agentsUpdate,
      create_backup: {
        agent_ids: haDraft.agentIds,
        include_database: haDraft.includeDatabase,
        include_all_addons: haDraft.includeAllAddons,
      },
      retention: {
        copies: haDraft.retentionMode === 'copies' ? clampedVal : null,
        days: haDraft.retentionMode === 'days' ? clampedVal : null,
      },
      schedule: {
        recurrence: haDraft.recurrence,
        days: haDraft.recurrence === 'custom_days' ? haDraft.days : [],
        time: haDraft.timeMode === 'custom' && /^\d{2}:\d{2}$/.test(haDraft.timeValue)
          ? haDraft.timeValue + ':00'
          : null,
      },
    })
    await refreshHaBackup(false)
    setMessage(a.haConfigSaved)
  }

  async function doRestore(payload: { name?: string; envelope?: unknown }) {
    await restoreProjectSnapshot(payload)
    try {
      for (const key of DASHBOARD_LOCAL_KEYS) localStorage.removeItem(key)
    } catch {
      // ignore storage restrictions
    }
    setMessage(a.restoreDone)
    setTimeout(() => location.reload(), 600)
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return
    if (fileInputRef.current) fileInputRef.current.value = ''
    let envelope: unknown
    try {
      envelope = JSON.parse(await file.text())
    } catch {
      setMessage(a.restoreBadFile)
      return
    }
    if (!window.confirm(a.restoreConfirm)) return
    await run(() => doRestore({ envelope }), a.restoreBadFile)
  }

  const fmt = (time?: number | string | null) => {
    const ms = typeof time === 'string' ? Date.parse(time) : time
    return ms && Number.isFinite(ms) ? new Date(ms).toLocaleString(locale) : a.unknown
  }

  const lastSensor = Date.parse(states['sensor.backup_last_successful_automatic_backup']?.state ?? '')
  const nextSensor = Date.parse(states['sensor.backup_next_scheduled_automatic_backup']?.state ?? '')
  const last = haInfo?.last_completed_automatic_backup
    ? Date.parse(haInfo.last_completed_automatic_backup)
    : haConfig?.last_completed_automatic_backup
      ? Date.parse(haConfig.last_completed_automatic_backup)
      : lastSensor
  const next = haInfo?.next_automatic_backup
    ? Date.parse(haInfo.next_automatic_backup)
    : haConfig?.next_automatic_backup
      ? Date.parse(haConfig.next_automatic_backup)
      : nextSensor
  const event = states['event.backup_automatic_backup']?.attributes.event_type
  const isBackupRunning = event === 'in_progress' || (haInfo?.state != null && haInfo.state !== 'idle')
  const hasEncryptionKey = Boolean(haConfig?.create_backup.password)
  const startFn = haBackup?.startAutomatic ?? start

  const allAgentOptions: HABackupAgent[] = haAgents.length
    ? haAgents
    : (haConfig?.create_backup.agent_ids ?? []).map(id => ({ agent_id: id, name: formatAgentLabel(id, []) }))

  const sortedBackups = [...(haInfo?.backups ?? [])].sort(
    (x, y) => Date.parse(y.date) - Date.parse(x.date)
  )

  return (
    <section className="space-y-4 text-sm leading-relaxed">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-xl font-bold text-slate-100">
          <Archive className="w-5 h-5 text-sky-300 shrink-0" />
          <span>{a.tab} · {a.title}</span>
        </h2>
        <button
          type="button"
          className={action + ' text-xs'}
          disabled={busy}
          onClick={() => void run(async () => {
            await Promise.all([refreshArchive(), refreshHaBackup(haDirty)])
          })}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{a.refresh}</span>
        </button>
      </div>

      <p className="text-amber-300 text-xs empty:hidden" role="status">
        {message || (unavailable || status?.healthy === false ? a.error : '')}
      </p>

      <fieldset disabled={busy} className="grid min-w-0 gap-4 lg:grid-cols-2">
        {/* Kort 1: Automatisk HA-sikkerhetskopi med fullt oppsett direkte i Mímir */}
        <section className="glass-card rounded-2xl p-5 space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-white">{a.full}</h3>
                {haConfig && (
                  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
                    hasEncryptionKey
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}>
                    {hasEncryptionKey ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                    {hasEncryptionKey ? a.haEncrypted : a.haUnencrypted}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                <span>{a.last} · <strong className="text-slate-100">{fmt(last)}</strong></span>
                <span>{a.next} · <strong className="text-slate-100">{fmt(next)}</strong></span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {startFn && (
                <button
                  type="button"
                  className={primaryAction + ' text-xs'}
                  disabled={isBackupRunning}
                  onClick={() => {
                    if (window.confirm(a.confirm)) {
                      void run(async () => {
                        await startFn()
                        setMessage(a.requested)
                        void refreshHaBackup(true)
                      }, a.check)
                    }
                  }}
                >
                  {a.start}
                </button>
              )}
              <a
                href="/config/backup/settings"
                target="_top"
                className={action + ' text-xs'}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{a.haOpenSettings}</span>
              </a>
            </div>
          </div>

          {isBackupRunning && <p className="text-xs text-sky-300 font-medium">{a.haStateRunning}</p>}
          {Number.isFinite(last) && Date.now() - last > 36 * 3600000 && <p className="text-xs text-amber-300">{a.old}</p>}
          {event === 'failed' && <p className="text-xs text-rose-300">{a.backup_failed}</p>}

          {haDraft && haConfig ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-sky-300">{a.haSetupTitle}</h4>
                <button
                  type="button"
                  className={primaryAction + ' text-xs'}
                  disabled={!haDirty || (haDraft.recurrence === 'custom_days' && haDraft.days.length === 0)}
                  onClick={() => void run(saveHaConfig, a.check)}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{a.haSaveConfig}</span>
                </button>
              </div>

              {/* Plan, tidspunkt og oppbevaring */}
              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">{a.haFrequency}</span>
                  <select
                    className={control + ' w-full'}
                    value={haDraft.recurrence}
                    onChange={e => updateDraft({ recurrence: e.target.value as HABackupRecurrence })}
                  >
                    <option value="daily">{a.haFreqDaily}</option>
                    <option value="custom_days">{a.haFreqCustom}</option>
                    <option value="never">{a.haFreqNever}</option>
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-slate-400">{a.haTimeMode}</span>
                  <div className="flex gap-1.5">
                    <select
                      className={control + ' flex-1 min-w-0'}
                      value={haDraft.timeMode}
                      onChange={e => updateDraft({ timeMode: e.target.value as 'auto' | 'custom' })}
                    >
                      <option value="auto">{a.haTimeAuto}</option>
                      <option value="custom">{a.haTimeCustom}</option>
                    </select>
                    {haDraft.timeMode === 'custom' && (
                      <input
                        type="time"
                        className={control + ' w-24'}
                        value={haDraft.timeValue}
                        onChange={e => updateDraft({ timeValue: e.target.value })}
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-slate-400">{a.haRetention}</span>
                  <div className="flex gap-1.5">
                    <select
                      className={control + ' flex-1 min-w-0'}
                      value={haDraft.retentionMode}
                      onChange={e => updateDraft({ retentionMode: e.target.value as 'copies' | 'days' | 'all' })}
                    >
                      <option value="copies">{a.haRetCopies}</option>
                      <option value="days">{a.haRetDays}</option>
                      <option value="all">{a.haRetAll}</option>
                    </select>
                    {haDraft.retentionMode !== 'all' && (
                      <input
                        type="number"
                        min={1}
                        max={365}
                        aria-label={a.haRetValue}
                        className={control + ' w-20'}
                        value={haDraft.retentionValue || ''}
                        onChange={e => updateDraft({ retentionValue: Math.max(1, Number(e.target.value)) })}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Ukedager ved valgte dager */}
              {haDraft.recurrence === 'custom_days' && (
                <div className="space-y-1.5 text-xs">
                  <div className="text-slate-400">{a.haDays}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_DAYS.map(d => {
                      const active = haDraft.days.includes(d)
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateDraft({
                            days: active ? haDraft.days.filter(x => x !== d) : [...haDraft.days, d],
                          })}
                          className={`rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                            active
                              ? 'border-sky-400 bg-sky-500/25 text-white'
                              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {a.haDayLabels[d]}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Innhold */}
              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={haDraft.includeDatabase}
                    onChange={e => updateDraft({ includeDatabase: e.target.checked })}
                  />
                  <span>{a.haIncludeDb}</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={haDraft.includeAllAddons}
                    onChange={e => updateDraft({ includeAllAddons: e.target.checked })}
                  />
                  <span>{a.haIncludeAddons}</span>
                </label>
              </div>

              {/* Lagringssteder (Lokal, Google Drive, OneDrive, NAS, osv.) */}
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">{a.haLocations}</span>
                  <span className="text-slate-400">{hasEncryptionKey ? a.haEncryptionActive : a.haEncryptionMissing}</span>
                </div>
                {allAgentOptions.length === 0 ? (
                  <p className="text-slate-400">{a.haNoLocations}</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {allAgentOptions.map(ag => {
                      const selected = haDraft.agentIds.includes(ag.agent_id)
                      const isProtected = hasEncryptionKey && Boolean(haDraft.agentProtected[ag.agent_id])
                      return (
                        <div
                          key={ag.agent_id}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                            selected
                              ? 'border-sky-500/45 bg-sky-500/10'
                              : 'border-slate-800 bg-slate-900/40'
                          }`}
                        >
                          <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={e => updateDraft({
                                agentIds: e.target.checked
                                  ? [...new Set([...haDraft.agentIds, ag.agent_id])]
                                  : haDraft.agentIds.filter(id => id !== ag.agent_id),
                              })}
                            />
                            <HardDrive className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">{ag.name || ag.agent_id}</div>
                              <div className="text-[10px] text-slate-400 truncate">{ag.agent_id}</div>
                            </div>
                          </label>
                          <button
                            type="button"
                            disabled={!hasEncryptionKey}
                            title={hasEncryptionKey ? (isProtected ? a.haEncrypted : a.haUnencrypted) : a.haEncryptionMissing}
                            onClick={() => updateDraft({
                              agentProtected: { ...haDraft.agentProtected, [ag.agent_id]: !isProtected },
                            })}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                              isProtected
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-700 bg-slate-950 text-slate-300'
                            }`}
                          >
                            {isProtected ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                            <span>{isProtected ? a.haEncrypted : a.haUnencrypted}</span>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
                <p className="text-slate-400">{a.haCloudTip}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 text-xs text-slate-300">
              <p>{a.how}</p>
              <p>{a.google}</p>
              {haApiUnavailable && <p className="text-slate-400">{a.haSetupUnavailable}</p>}
            </div>
          )}

          {/* Eksisterende HA-sikkerhetskopier */}
          {haInfo && (
            <details className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-200">
                {a.haBackupsList} ({sortedBackups.length})
              </summary>
              {sortedBackups.length === 0 ? (
                <p className="mt-2 text-slate-400">{a.haNoBackups}</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-800/80 max-h-64 overflow-auto">
                  {sortedBackups.map(bk => {
                    const agentEntries = Object.entries(bk.agents ?? {})
                    const maxSize = agentEntries.reduce((m, [, v]) => Math.max(m, v.size ?? 0), 0)
                    return (
                      <li key={bk.backup_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-100 truncate">{bk.name || bk.backup_id}</div>
                          <div className="text-[11px] text-slate-400 flex flex-wrap gap-2 mt-0.5">
                            <span>{fmt(bk.date)}</span>
                            <span>· {formatBytesMb(maxSize, locale)}</span>
                            {agentEntries.map(([agId, meta]) => (
                              <span
                                key={agId}
                                className="inline-flex items-center gap-1 rounded bg-slate-900 border border-slate-700/80 px-1.5 py-0.5 text-[10px] text-slate-300"
                              >
                                {meta.protected && <Lock className="w-2.5 h-2.5 text-emerald-400" />}
                                {formatAgentLabel(agId, haAgents)}
                              </span>
                            ))}
                          </div>
                        </div>
                        {haBackup && (
                          <button
                            type="button"
                            className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[11px] font-semibold text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                            onClick={() => {
                              if (window.confirm(a.haDeleteConfirm)) {
                                void run(async () => {
                                  await haBackup.deleteBackup(bk.backup_id)
                                  await refreshHaBackup(haDirty)
                                  setMessage(a.haBackupDeleted)
                                }, a.check)
                              }
                            }}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{a.haDeleteBackup}</span>
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </details>
          )}
        </section>

        {/* Kort 2: Lokale prosjektkopier med 1-klikk gjenoppretting + JSON-import */}
        <section className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">{a.project}</h3>
          <p className="text-xs text-slate-300">{a.explain}</p>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              className={action}
              onClick={() => void run(async () => {
                const { name } = await archive<{ name: string | null }>('project', true)
                await refreshArchive()
                setMessage(name ? a.saved : a.empty)
              })}
            >
              <Check className="w-3.5 h-3.5 text-emerald-300" />
              <span>{a.create}</span>
            </button>
            <button
              type="button"
              className={action}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5 text-sky-300" />
              <span>{a.importRestore}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={e => void handleImportFile(e.target.files?.[0])}
            />
          </div>
          {status?.snapshotError && <p className="text-xs text-rose-300">{a.snapshot_error}</p>}
          <div className="divide-y divide-slate-800/80">
            {status?.snapshots.map(item => (
              <div key={item.name} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-200">{a[item.kind]}</span>
                  <span className="text-slate-400"> · {fmt(item.at)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-400 px-2 py-1 text-cyan-300 cursor-pointer"
                    onClick={() => void run(async () => download(item.name, await archive('project?name=' + encodeURIComponent(item.name))))}
                  >
                    ↓ JSON
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-1 text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                    onClick={() => {
                      if (window.confirm(a.restoreConfirm)) {
                        void run(() => doRestore({ name: item.name }), a.error)
                      }
                    }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{a.restoreBtn}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Kort 3: Strømhistorikk (SQLite) */}
        <section className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="font-semibold text-sm text-white">
            {a.usage}{status?.bytes != null && status.bytes > 0 ? ' · ' + (status.bytes / 1048576).toFixed(1) + ' MB' : ''}
          </h3>
          <p className="text-xs text-slate-300">{a.retention}</p>
          {status?.collector === 'client_push' && <p className="text-xs text-amber-300">{a.inactive}</p>}
          {status?.latest && Date.now() - status.latest > 300000 && <p className="text-xs text-amber-300">{a.stale}</p>}
          <div className="text-xs space-y-1 text-slate-300">
            <p>{a.power} · <strong className="text-slate-100">{fmt(status?.latest)}</strong></p>
            <p>{a.meter} · <strong className="text-slate-100">{fmt(status?.recorder)}</strong></p>
          </div>
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label>
              {a.date}
              <input type="date" value={date} className={'block mt-1 ' + control} onChange={e => setDate(e.target.value)} />
            </label>
            <label>
              {a.resolution}
              <select value={span} className={'block mt-1 ' + control} onChange={e => setSpan(Number(e.target.value))}>
                <option value={10000}>{a.ten}</option>
                <option value={60000}>{a.minute}</option>
                <option value={3600000}>{a.hour}</option>
                <option value={0}>{a.events}</option>
              </select>
            </label>
            {[true, false].map(csv => (
              <button
                type="button"
                key={String(csv)}
                className={action}
                disabled={!date}
                onClick={() => void run(() => saveRows(csv))}
              >
                ↓ {csv ? 'CSV' : 'JSON'}
              </button>
            ))}
          </div>
        </section>

        {/* Kort 4: Driftslogg */}
        <details className="glass-card rounded-2xl p-5 lg:col-span-2 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-200">{a.eventsTitle}</summary>
          <p className="my-2 text-slate-400">{a.logtext}</p>
          <ul className="max-h-44 overflow-auto space-y-1">
            {status?.events.map((row, i) => (
              <li key={i}>
                {fmt(row.at)} · {String(a[row.code as keyof typeof a] ?? a.unknown)} × {row.count}
              </li>
            ))}
          </ul>
        </details>
      </fieldset>
    </section>
  )
}
