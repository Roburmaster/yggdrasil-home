import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, RefreshCw, ScrollText, Search } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState, HALogbookEvent } from '../types/ha'
import {
  createDemoLogbookEvents,
  formatActivityAsText,
  normalizeLogbookEvents,
  type ActivityCategory,
} from '../utils/activityLog'

interface Props {
  states: Record<string, HAEntityState>
  liveEvents: HALogbookEvent[]
  fetchLogbook: (hoursBack: number) => Promise<HALogbookEvent[]>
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

export default function ActivityLogView({ states, liveEvents, fetchLogbook, demo, connected }: Props) {
  const { t, lang, locale } = useLanguage()
  const al = t.activityLog
  const [hours, setHours] = useState<number>(6)
  const [category, setCategory] = useState<'all' | ActivityCategory>('all')
  const [query, setQuery] = useState('')
  const [historyEvents, setHistoryEvents] = useState<HALogbookEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)
  const mountedRef = useRef(true)

  const loadHistory = async (h: number) => {
    if (demo) {
      setHistoryEvents(createDemoLogbookEvents(Date.now()))
      setError(false)
      return
    }
    if (!connected) return
    setLoading(true)
    setError(false)
    try {
      const rows = await fetchLogbook(h)
      if (mountedRef.current) setHistoryEvents(rows)
    } catch {
      if (mountedRef.current) setError(true)
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    void loadHistory(hours)
    return () => { mountedRef.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours, demo, connected])

  const entries = useMemo(
    () => normalizeLogbookEvents(historyEvents, demo ? [] : liveEvents, states, lang),
    [historyEvents, liveEvents, states, lang, demo]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter(e => {
      if (category !== 'all' && e.category !== category) return false
      if (!q) return true
      return `${e.name} ${e.entityId} ${e.summary} ${e.triggerSource} ${e.domain}`.toLowerCase().includes(q)
    })
  }, [entries, category, query])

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

      {/* Filter pills + search */}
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
            {filtered.slice(0, 400).map(entry => (
              <div
                key={entry.key}
                className="px-3.5 py-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 hover:bg-slate-900/70 transition"
              >
                <span className="text-slate-500 tabular-nums shrink-0">
                  {fmtDate(entry.timeMs)} {fmtTime(entry.timeMs)}
                </span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border shrink-0 ${CATEGORY_STYLES[entry.category]}`}>
                  {entry.domain}
                </span>
                <span className="font-semibold text-slate-100 break-words">{entry.name}</span>
                <span className="text-emerald-300 break-words">{entry.summary}</span>
                {entry.triggerSource && (
                  <span className="text-slate-400 break-words">
                    ({al.triggeredBy} {entry.triggerSource})
                  </span>
                )}
                {entry.live && (
                  <span className="ml-auto rounded bg-emerald-500/20 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    LIVE
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
