import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
  ScrollText,
  Search,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type {
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HAEntityState,
  HALogbookEvent,
} from '../types/ha'
import {
  createDemoLogbookEvents,
  createDemoTraces,
  formatActivityAsText,
  formatTraceDetailAsLines,
  mergeActivityEntries,
  normalizeAutomationTraces,
  normalizeLogbookEvents,
  type ActivityCategory,
  type ActivityEntry,
} from '../utils/activityLog'

interface Props {
  states: Record<string, HAEntityState>
  liveEvents: HALogbookEvent[]
  fetchLogbook: (hoursBack: number) => Promise<HALogbookEvent[]>
  fetchAutomationTraces?: (itemId?: string) => Promise<HAAutomationTraceSummary[]>
  fetchAutomationTraceDetail?: (itemId: string, runId: string) => Promise<HAAutomationTraceDetail | null>
  demo: boolean
  connected: boolean
}

const HOURS_OPTIONS = [1, 6, 24, 72] as const
const CATEGORIES: Array<'all' | ActivityCategory> = ['all', 'automation', 'climate', 'control', 'sensor', 'other']

const CATEGORY_STYLES: Record<ActivityCategory, string> = {
  automation: 'text-violet-300 border-violet-500/40 bg-violet-500/15',
  climate: 'text-amber-300 border-amber-500/40 bg-amber-500/15',
  control: 'text-cyan-300 border-cyan-500/40 bg-cyan-500/15',
  sensor: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15',
  other: 'text-slate-300 border-slate-600/50 bg-slate-800/50',
}

function downloadText(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export default function ActivityLogView({
  states,
  liveEvents,
  fetchLogbook,
  fetchAutomationTraces,
  fetchAutomationTraceDetail,
  demo,
  connected,
}: Props) {
  const { t, lang, locale } = useLanguage()
  const al = t.activityLog
  const [hours, setHours] = useState<number>(6)
  const [category, setCategory] = useState<'all' | ActivityCategory>('all')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [historyEvents, setHistoryEvents] = useState<HALogbookEvent[]>([])
  const [traces, setTraces] = useState<HAAutomationTraceSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [traceError, setTraceError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [traceDetails, setTraceDetails] = useState<Record<string, HAAutomationTraceDetail | 'loading' | 'error'>>({})
  const [copiedTraceKey, setCopiedTraceKey] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const statesRef = useRef(states)
  statesRef.current = states

  const loadTracesWithFallback = useCallback(async (): Promise<HAAutomationTraceSummary[]> => {
    if (!fetchAutomationTraces) return []
    let firstErr: string | null = null
    try {
      const all = await fetchAutomationTraces()
      if (all.length > 0) {
        if (mountedRef.current) setTraceError(null)
        return all
      }
    } catch (err) {
      firstErr = err instanceof Error ? err.message : String(err)
    }

    // Fallback: query per-automation item_id (prioritizing Vanaheim + recently triggered automations)
    const candidates = Object.values(statesRef.current)
      .filter(s => s.entity_id.startsWith('automation.') && typeof s.attributes?.id === 'string' && s.attributes.id.trim())
      .map(s => ({
        itemId: String(s.attributes.id).trim(),
        isVanaheim: String(s.attributes.id).trim().startsWith('vanaheim_'),
        lastTriggered: String(s.attributes.last_triggered ?? ''),
      }))
      .sort((a, b) => {
        if (a.isVanaheim !== b.isVanaheim) return a.isVanaheim ? -1 : 1
        return b.lastTriggered.localeCompare(a.lastTriggered)
      })
      .slice(0, 12)

    if (candidates.length === 0) {
      if (mountedRef.current) setTraceError(firstErr)
      return []
    }

    const settled = await Promise.allSettled(candidates.map(c => fetchAutomationTraces(c.itemId)))
    const combined: HAAutomationTraceSummary[] = []
    let anyFulfilled = false
    let fallbackErr: string | null = null
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        anyFulfilled = true
        combined.push(...r.value)
      } else if (!fallbackErr) {
        fallbackErr = r.reason instanceof Error ? r.reason.message : String(r.reason)
      }
    }
    if (mountedRef.current) {
      setTraceError(anyFulfilled ? null : fallbackErr ?? firstErr)
    }
    return combined
  }, [fetchAutomationTraces])

  const loadHistory = async (h: number) => {
    if (demo) {
      const now = Date.now()
      setHistoryEvents(createDemoLogbookEvents(now))
      setTraces(createDemoTraces(now))
      setError(false)
      setTraceError(null)
      return
    }
    if (!connected) return
    setLoading(true)
    setError(false)
    try {
      const [logRes, traceRes] = await Promise.allSettled([
        fetchLogbook(h),
        loadTracesWithFallback(),
      ])
      if (!mountedRef.current) return
      if (logRes.status === 'fulfilled') {
        setHistoryEvents(logRes.value)
      } else {
        setError(true)
      }
      if (traceRes.status === 'fulfilled') {
        setTraces(traceRes.value)
      }
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    void loadHistory(hours)
    return () => {
      mountedRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours, demo, connected])

  // Auto-refresh HA automation traces shortly after any live automation activation arrives
  const latestLiveAutoWhen = useMemo(() => {
    const autoEv = liveEvents.find(
      ev => ev.domain === 'automation' || (ev.entity_id ?? '').startsWith('automation.')
    )
    return autoEv ? autoEv.when : 0
  }, [liveEvents])

  useEffect(() => {
    if (demo || !connected || !latestLiveAutoWhen || !fetchAutomationTraces) return
    const timer = window.setTimeout(() => {
      void loadTracesWithFallback().then(list => {
        if (mountedRef.current && list.length > 0) setTraces(list)
      })
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [latestLiveAutoWhen, demo, connected, fetchAutomationTraces, loadTracesWithFallback])

  const minTimeMs = useMemo(() => Date.now() - hours * 3600 * 1000, [hours, historyEvents, traces])

  const entries = useMemo(() => {
    const logbookEntries = normalizeLogbookEvents(historyEvents, demo ? [] : liveEvents, states, lang)
    const traceEntries = normalizeAutomationTraces(traces, states, lang, minTimeMs)
    return mergeActivityEntries(logbookEntries, traceEntries)
  }, [historyEvents, liveEvents, traces, states, lang, demo, minTimeMs])

  const issueCount = useMemo(
    () => entries.filter(e => e.severity === 'error' || e.severity === 'warn').length,
    [entries]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter(e => {
      if (issuesOnly && e.severity !== 'error' && e.severity !== 'warn') return false
      if (category !== 'all' && e.category !== category) return false
      if (!q) return true
      return `${e.name} ${e.entityId} ${e.summary} ${e.triggerSource} ${e.detail ?? ''} ${e.domain}`
        .toLowerCase()
        .includes(q)
    })
  }, [entries, category, issuesOnly, query])

  const plainText = useMemo(() => formatActivityAsText(filtered, locale, lang), [filtered, locale, lang])

  const handleCopy = async () => {
    if (!plainText) return
    try {
      await navigator.clipboard.writeText(plainText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard unavailable
    }
  }

  const handleToggleTrace = async (entry: ActivityEntry) => {
    if (!entry.traceRef) return
    const key = entry.key
    if (expandedKey === key) {
      setExpandedKey(null)
      return
    }
    setExpandedKey(key)
    if (traceDetails[key] && traceDetails[key] !== 'error') return

    if (demo) {
      setTraceDetails(prev => ({
        ...prev,
        [key]: {
          item_id: entry.traceRef!.itemId,
          run_id: entry.traceRef!.runId,
          state: 'stopped',
          script_execution: 'finished',
          timestamp: { start: new Date(entry.timeMs).toISOString() },
          trigger: 'time',
          last_step: 'action/0/choose/0/sequence/0',
          trace: {
            'trigger/0': [
              {
                path: 'trigger/0',
                timestamp: new Date(entry.timeMs).toISOString(),
                changed_variables: { trigger: { platform: 'time', id: 'trg_start' } },
              },
            ],
            'action/0/choose/0/sequence/0': [
              {
                path: 'action/0/choose/0/sequence/0',
                timestamp: new Date(entry.timeMs + 80).toISOString(),
                result: { params: { domain: 'climate', service: 'set_hvac_mode' } },
              },
            ],
          },
        },
      }))
      return
    }

    if (!fetchAutomationTraceDetail) return
    setTraceDetails(prev => ({ ...prev, [key]: 'loading' }))
    try {
      const detail = await fetchAutomationTraceDetail(entry.traceRef.itemId, entry.traceRef.runId)
      if (!mountedRef.current) return
      setTraceDetails(prev => ({ ...prev, [key]: detail ?? 'error' }))
    } catch {
      if (mountedRef.current) {
        setTraceDetails(prev => ({ ...prev, [key]: 'error' }))
      }
    }
  }

  const handleCopyTrace = async (key: string, detail: HAAutomationTraceDetail) => {
    const text = formatTraceDetailAsLines(detail, locale).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopiedTraceKey(key)
      setTimeout(() => setCopiedTraceKey(prev => (prev === key ? null : prev)), 2000)
    } catch {
      // clipboard unavailable
    }
  }

  const fmtTime = (ms: number) =>
    new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const fmtDate = (ms: number) =>
    new Date(ms).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })

  const btn =
    'rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 transition'

  return (
    <section className="glass-card rounded-2xl p-4 md:p-6 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2.5 text-xl font-bold text-slate-100">
            <ScrollText className="w-5 h-5 text-emerald-300 shrink-0" />
            <span>{al.tab} · {al.title}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{al.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={al.rangeLabel}
            value={hours}
            onChange={e => setHours(Number(e.target.value))}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {HOURS_OPTIONS.map(h => (
              <option key={h} value={h}>
                {h === 1 ? al.last1h : h === 6 ? al.last6h : h === 24 ? al.last24h : al.last72h}
              </option>
            ))}
          </select>
          <button type="button" className={btn} disabled={loading} onClick={() => void loadHistory(hours)}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{al.refresh}</span>
          </button>
          <button type="button" className={btn} disabled={!plainText} onClick={() => void handleCopy()}>
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? al.copied : al.copy}</span>
          </button>
          <button
            type="button"
            className={btn}
            disabled={!plainText}
            onClick={() => downloadText(`yggdrasil-log-${new Date().toISOString().slice(0, 10)}.txt`, plainText)}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{al.downloadTxt}</span>
          </button>
        </div>
      </div>

      {/* Filter pills + issues toggle + search */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map(cat => {
            const count = cat === 'all' ? entries.length : entries.filter(e => e.category === cat).length
            const active = category === cat
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(cat)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                  active
                    ? 'border-emerald-400/60 bg-emerald-500/20 text-white'
                    : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                }`}
              >
                {al.categories[cat]} ({count})
              </button>
            )
          })}
          <button
            type="button"
            aria-pressed={issuesOnly}
            onClick={() => setIssuesOnly(v => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition ${
              issuesOnly
                ? 'border-amber-400/70 bg-amber-500/20 text-amber-100'
                : 'border-slate-700/80 bg-slate-900/70 text-amber-300 hover:border-amber-400/50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{al.issuesOnly} ({issueCount})</span>
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label={al.searchPlaceholder}
            placeholder={al.searchPlaceholder}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>
      </div>

      {error && <p className="text-xs text-amber-300">{al.loadError}</p>}
      {traceError && (
        <p className="text-xs text-amber-300">
          {al.traceListError}: <span className="font-mono">{traceError}</span>
        </p>
      )}

      {/* Monospace readable text log */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/90 overflow-hidden">
        {loading && entries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">{al.loading}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            {entries.length > 0 ? al.noMatch : al.empty}
          </div>
        ) : (
          <div className="max-h-[62vh] overflow-auto divide-y divide-slate-800/70 font-mono text-xs">
            {filtered.slice(0, 400).map(entry => {
              const isExpanded = expandedKey === entry.key
              const detailState = traceDetails[entry.key]
              const summaryColor =
                entry.severity === 'error'
                  ? 'text-rose-300 font-semibold'
                  : entry.severity === 'warn'
                    ? 'text-amber-300 font-semibold'
                    : 'text-emerald-300'
              const rowBg =
                entry.severity === 'error'
                  ? 'bg-rose-950/25 hover:bg-rose-950/40'
                  : entry.severity === 'warn'
                    ? 'bg-amber-950/15 hover:bg-amber-950/30'
                    : 'hover:bg-slate-900/70'

              return (
                <div key={entry.key} className={`transition ${rowBg}`}>
                  <div className="px-3.5 py-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="text-slate-500 tabular-nums shrink-0">
                      {fmtDate(entry.timeMs)} {fmtTime(entry.timeMs)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border shrink-0 ${CATEGORY_STYLES[entry.category]}`}
                    >
                      {entry.domain}
                    </span>
                    <span className="font-semibold text-slate-100 break-words">{entry.name}</span>
                    <span className={`${summaryColor} break-words`}>{entry.summary}</span>
                    {entry.detail ? (
                      <span className="text-slate-400 break-words">· {entry.detail}</span>
                    ) : (
                      entry.triggerSource && (
                        <span className="text-slate-400 break-words">
                          ({al.triggeredBy} {entry.triggerSource})
                        </span>
                      )
                    )}
                    <div className="ml-auto flex items-center gap-1.5">
                      {entry.live && (
                        <span className="rounded bg-emerald-500/20 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          LIVE
                        </span>
                      )}
                      {entry.traceRef && (fetchAutomationTraceDetail || demo) && (
                        <button
                          type="button"
                          onClick={() => void handleToggleTrace(entry)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-cyan-300 hover:border-cyan-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          <span>{isExpanded ? al.hideTrace : al.showTrace}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && entry.traceRef && (
                    <div className="px-4 pb-3 pt-1 border-t border-slate-800/70 bg-slate-950/90 space-y-2">
                      {detailState === 'loading' && (
                        <div className="text-[11px] text-slate-400">{al.traceLoading}</div>
                      )}
                      {detailState === 'error' && (
                        <div className="text-[11px] text-amber-300">{al.traceLoadError}</div>
                      )}
                      {detailState && detailState !== 'loading' && detailState !== 'error' && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400">
                              {al.traceStepsTitle}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyTrace(entry.key, detailState)}
                              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 hover:border-cyan-400 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedTraceKey === entry.key ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedTraceKey === entry.key ? al.copied : al.copyTrace}</span>
                            </button>
                          </div>
                          <pre className="text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words bg-slate-900/70 border border-slate-800 rounded-lg p-2.5 overflow-x-auto">
                            {formatTraceDetailAsLines(detailState, locale).join('\n')}
                          </pre>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
