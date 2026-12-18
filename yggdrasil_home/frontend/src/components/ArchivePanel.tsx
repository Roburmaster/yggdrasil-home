import { useEffect, useRef, useState } from 'react'
import { Archive } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { archive, exportRows, historyRows, type ArchiveStatus, type EventRow, type EnergyRow } from '../services/archive'
import type { HAEntityState } from '../types/ha'

const control = 'rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-slate-100 disabled:opacity-50'
const action = control + ' hover:border-cyan-400 cursor-pointer'
const day = 86400000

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

export default function ArchivePanel({ states, start }: {
  states: Record<string, HAEntityState>
  start?: () => Promise<void>
}) {
  const { t, locale } = useLanguage()
  const a = t.archive
  const [unavailable, setUnavailable] = useState(false)
  const [status, setStatus] = useState<ArchiveStatus>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [date, setDate] = useState(() => new Date(Date.now() - day).toISOString().slice(0,10))
  const [span, setSpan] = useState(3600000)
  const mountedRef = useRef(true)
  const refresh = async () => {
    const next = await archive<ArchiveStatus>('status')
    if (!mountedRef.current) return
    setStatus(next)
    setUnavailable(false)
  }
  useEffect(() => {
    mountedRef.current = true
    const update = () => refresh().catch(() => { if (mountedRef.current) setUnavailable(true) })
    void update()
    const timer = setInterval(update, 60000)
    return () => { mountedRef.current = false; clearInterval(timer) }
  }, [])

  async function run(fn: () => Promise<void>, error: string = a.error) {
    setBusy(true)
    setMessage('')
    try { await fn() } catch { if (mountedRef.current) setMessage(error) }
    finally { if (mountedRef.current) setBusy(false) }
  }

  async function saveRows(csv: boolean) {
    const from = Date.parse(date + 'T00:00:00Z')
    const days = span === 10000 ? 1 : span === 60000 ? 7 : 31
    const rows = await historyRows<EnergyRow | EventRow>(from, from + days * day, span)
    if (!rows.length) return setMessage(a.none)
    download('yggdrasil-' + (span ? 'energy-' + span : 'events') + '-' + date + (csv ? '.csv' : '.json'),
      csv ? exportRows(rows) : rows)
  }

  const fmt = (time?: number) => time && Number.isFinite(time) ? new Date(time).toLocaleString(locale) : a.unknown
  const last = Date.parse(states['sensor.backup_last_successful_automatic_backup']?.state ?? '')
  const next = Date.parse(states['sensor.backup_next_scheduled_automatic_backup']?.state ?? '')
  const event = states['event.backup_automatic_backup']?.attributes.event_type
  return <section className="space-y-4 text-sm leading-relaxed">
    <h2 className="flex items-center gap-3 text-xl font-bold text-slate-100">
      <Archive className="w-5 h-5 text-sky-300 shrink-0" />
      <span>{a.tab} · {a.title}</span>
    </h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 lg:grid-cols-2">
      <section className="glass-card rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold">{a.full}</h3>
        <p className="text-slate-300">{a.how}</p>
        <p className="text-slate-300">{a.google}</p>
        <p>{a.last} · {fmt(last)}</p>
        <p>{a.next} · {fmt(next)}</p>
        {Date.now() - last > 36 * 3600000 && <p className="text-amber-300">{a.old}</p>}
        {event === 'failed' && <p className="text-rose-300">{a.backup_failed}</p>}
        {start && <button type="button" className={action} disabled={event === 'in_progress'} onClick={() => {
          if (window.confirm(a.confirm)) void run(async () => { await start(); setMessage(a.requested) }, a.check)
        }}>{a.start}</button>}
      </section>
      <section className="glass-card rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold">{a.project}</h3>
        <p className="text-slate-300">{a.explain}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} onClick={() => void run(async () => {
            const { name } = await archive<{ name: string | null }>('project', true)
            await refresh()
            setMessage(name ? a.saved : a.empty)
          })}>{a.create}</button>
          <button type="button" className={action} onClick={() => void run(refresh)}>{a.refresh}</button>
        </div>
        {status?.snapshotError && <p className="text-rose-300">{a.snapshot_error}</p>}
        {status?.snapshots.map(item =>
          <button type="button" className="block text-left text-cyan-300 underline py-1" key={item.name}
            onClick={() => void run(async () => download(item.name, await archive('project?name=' + encodeURIComponent(item.name))))}>
            {a[item.kind]} · {fmt(item.at)} ↓ JSON
          </button>)}
      </section>
      <section className="glass-card rounded-2xl p-5 space-y-3 lg:col-span-2">
        <h3 className="font-semibold text-sm">{a.usage}{status?.bytes != null && status.bytes > 0 ? ' · ' + (status.bytes / 1048576).toFixed(1) + ' MB' : ''}</h3>
        <p className="text-slate-300">{a.retention}</p>
        {status?.collector === 'client_push' && <p className="text-amber-300">{a.inactive}</p>}
        {status?.latest && Date.now() - status.latest > 300000 && <p className="text-amber-300">{a.stale}</p>}
        <p>{a.power} · {fmt(status?.latest)}</p>
        <p>{a.meter} · {fmt(status?.recorder)}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label>{a.date}<input type="date" value={date} className={'block ' + control} onChange={e => setDate(e.target.value)} /></label>
          <label>{a.resolution}<select value={span} className={'block ' + control} onChange={e => setSpan(Number(e.target.value))}>
            <option value={10000}>{a.ten}</option>
            <option value={60000}>{a.minute}</option>
            <option value={3600000}>{a.hour}</option>
            <option value={0}>{a.events}</option>
          </select></label>
          {[true,false].map(csv => <button type="button" key={String(csv)} className={action} disabled={!date}
            onClick={() => void run(() => saveRows(csv))}>↓ {csv ? 'CSV' : 'JSON'}</button>)}
        </div>
      </section>
      <p className="text-amber-300 lg:col-span-2 empty:hidden" role="status">{message || (unavailable || status?.healthy === false ? a.error : '')}</p>
      <details className="glass-card rounded-2xl p-5 lg:col-span-2">
        <summary className="cursor-pointer">{a.eventsTitle}</summary>
        <p className="my-2 text-slate-400">{a.logtext}</p>
        <ul className="max-h-44 overflow-auto space-y-1">
          {status?.events.map((row,i) => <li key={i}>{fmt(row.at)} · {a[row.code as keyof typeof a] ?? a.unknown} × {row.count}</li>)}
        </ul>
      </details>
    </fieldset>
  </section>
}
