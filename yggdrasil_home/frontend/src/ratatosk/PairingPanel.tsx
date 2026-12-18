import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Loader2, PlusCircle, Square, TriangleAlert } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { applyPermitEvent, PERMIT_DURATIONS, roleOf, type PairingEntry } from './model'
import type { RatatoskApi, Unsubscribe, ZhaDevice } from './types'
import { ratatoskButton } from './ui'

interface Props {
  api: RatatoskApi
  devices: ZhaDevice[] | null
  state: 'idle' | 'loading' | 'missing' | 'error'
  via: string | undefined
  onVia: (ieee: string | undefined) => void
  onReady: () => void
  onInbox: () => void
}

export default function PairingPanel({ api, devices, state, via, onVia, onReady, onInbox }: Props) {
  const { t } = useLanguage()
  const r = t.ratatosk
  const [duration, setDuration] = useState<number>(PERMIT_DURATIONS[0])
  const [endsAt, setEndsAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [entries, setEntries] = useState<PairingEntry[]>([])
  const stopRef = useRef<Unsubscribe | null>(null)
  const openRef = useRef(false)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  const routers = useMemo(
    () => (devices ?? []).filter(d => roleOf(d.device_type) !== 'end' && d.available !== false)
      .sort((a, b) => (roleOf(a.device_type) === 'coordinator' ? -1 : 0) - (roleOf(b.device_type) === 'coordinator' ? -1 : 0) ||
        String(a.user_given_name || a.name).localeCompare(String(b.user_given_name || b.name))),
    [devices]
  )
  const remaining = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0
  const open = endsAt !== null && remaining > 0

  useEffect(() => {
    if (!endsAt) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [endsAt])

  useEffect(() => {
    openRef.current = open
  }, [open])

  // Leaving Ratatosk closes the network if it is still open, and always ends the subscription.
  useEffect(() => () => {
    const stop = stopRef.current
    stopRef.current = null
    void stop?.()
    if (openRef.current) void closeNetwork(api)
  }, [api])

  async function start() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    await stopRef.current?.()
    stopRef.current = null
    try {
      const target = via && routers.some(d => d.ieee.toLowerCase() === via) ? routers.find(d => d.ieee.toLowerCase() === via)!.ieee : undefined
      stopRef.current = await api.zhaPermit(duration, target, event => {
        setEntries(list => applyPermitEvent(list, event))
        if (event.type === 'device_fully_initialized') onReadyRef.current()
      })
      setNow(Date.now())
      setEndsAt(Date.now() + duration * 1000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function stop() {
    if (busy) return
    setBusy(true)
    const current = stopRef.current
    stopRef.current = null
    await current?.()
    await closeNetwork(api)
    setEndsAt(null)
    setBusy(false)
  }

  if (state === 'missing') return <p className="text-sm text-amber-200">{r.zhaMissing}</p>
  if (!devices) return <p className="text-sm text-slate-400">{state === 'error' ? r.loadFailed : r.waiting}</p>

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <div className="flex flex-col gap-3">
        <p className="text-xs text-slate-300">{r.pairIntro}</p>
        <p className="text-[11px] text-amber-200 flex gap-1.5"><TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />{r.pairWarning}</p>
        <label className="text-[11px] text-slate-400 flex flex-col gap-1">
          {r.pairViaLabel}
          <select value={via ?? ''} disabled={open} onChange={e => onVia(e.target.value || undefined)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white">
            <option value="">{r.pairViaAny}</option>
            {routers.map(d => (
              <option key={d.ieee} value={d.ieee.toLowerCase()}>
                {(d.user_given_name || d.name || d.ieee) + ' · ' + (roleOf(d.device_type) === 'coordinator' ? r.roleCoordinator : r.roleRouter)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-slate-400 flex flex-col gap-1">
          {r.durationLabel}
          <select value={duration} disabled={open} onChange={e => setDuration(Number(e.target.value))}
            className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white">
            {PERMIT_DURATIONS.map(s => <option key={s} value={s}>{r.seconds(s)}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-2 flex-wrap">
          {open ? (
            <button type="button" className={ratatoskButton} disabled={busy} onClick={() => void stop()}>
              <Square className="w-3.5 h-3.5" /> {r.pairStop}
            </button>
          ) : (
            <button type="button" className={`${ratatoskButton} border-lime-500/50 text-lime-100`} disabled={busy} onClick={() => void start()}>
              <PlusCircle className="w-3.5 h-3.5" /> {r.pairStart}
            </button>
          )}
        </div>
        {open && (
          <div className="rounded-xl border border-lime-500/40 bg-lime-500/10 p-3">
            <p className="text-sm font-semibold text-lime-100 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> {r.pairOpen(remaining)}
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-lime-400 transition-all" style={{ width: `${(remaining / duration) * 100}%` }} />
            </div>
          </div>
        )}
        {endsAt !== null && !open && <p className="text-xs text-slate-400">{r.pairClosed}</p>}
        {failed && <p className="text-xs text-rose-300">{r.pairFailed}</p>}
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
        {entries.length === 0 ? (
          <p className="text-xs text-slate-500">{r.pairNone}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {entries.map(entry => (
              <li key={entry.ieee} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0">
                  <span className="block text-slate-100 truncate">{entry.name || r.unknownDevice}</span>
                  <span className="block text-[10px] text-slate-500 font-mono">{entry.ieee}</span>
                </span>
                <span className={`shrink-0 flex items-center gap-1 ${entry.stage === 'ready' ? 'text-emerald-300' : 'text-amber-200'}`}>
                  {entry.stage === 'ready' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {entry.stage === 'joined' ? r.stageJoined : entry.stage === 'interviewing' ? r.stageInterviewing : r.stageReady}
                </span>
              </li>
            ))}
          </ul>
        )}
        {entries.some(entry => entry.stage === 'ready') && (
          <button type="button" className={`${ratatoskButton} mt-3`} onClick={onInbox}>{r.goToInbox}</button>
        )}
      </div>
    </div>
  )
}

/** ZHA has no "close" command; permitting for 0 seconds closes joining. */
async function closeNetwork(api: RatatoskApi) {
  try {
    const stop = await api.zhaPermit(0, undefined, () => undefined)
    await stop()
  } catch {
    // The window closes by itself when the timer runs out.
  }
}
