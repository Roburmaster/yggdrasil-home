import { memo, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HourlyStatEntry } from '../types/ha'
import { auditMonth, clock } from '../utils/energyAudit.mjs'
import { listMonths, parseTable, readTable, type Table } from '../utils/elhub'
import { usePowerGoals } from '../config/powerLimit'

export type LoadHours = (from: number, until: number) => Promise<{ rows: HourlyStatEntry[]; estimated: boolean } | null>
type Report = ReturnType<typeof auditMonth>
const button = 'rounded-lg border border-cyan-400/30 bg-cyan-400/10 text-cyan-200 px-3 py-2 hover:bg-cyan-400/20 disabled:opacity-50'

export function AuditPanel({ load }: { load: LoadHours }) {
  const { t, locale } = useLanguage()
  const a = t.audit
  const dialog = useRef<HTMLDialogElement>(null)
  const [table, setTable] = useState<Table>()
  const [minutes, setMinutes] = useState(60)
  const [excel, setExcel] = useState(false)
  const [selection, setSelection] = useState('')
  const months = useMemo(() => {
    try { return table ? listMonths(table) : [] } catch { return [] }
  }, [table])
  const [skipped, setSkipped] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<'error' | 'failed' | 'empty'>()
  const [result, setResult] = useState<{ report: Report; estimated: boolean }>()
  const reset = () => { setSkipped(0); setResult(undefined); setMessage(undefined) }

  async function select(file: File) {
    reset()
    setTable(undefined)
    setSelection('')
    setMinutes(60)
    setBusy(true)
    try {
      if (file.size > 8_000_000) throw Error()
      const bytes = await file.arrayBuffer()
      setExcel(/\.xlsx$/i.test(file.name))
      if (/\.xlsx$/i.test(file.name)) {
        const { readWorkbook } = await import('../utils/elhubWorkbook')
        setTable(await readWorkbook(bytes))
        return
      }
      const text = new TextDecoder().decode(bytes)
      setTable(readTable(text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : text))
    } catch { setMessage('error') }
    finally { setBusy(false) }
  }

  async function run() {
    if (!table) return
    reset()
    setBusy(true)
    try {
      const { input, preview, from, until, skipped } = parseTable(table, minutes, selection || months[0])
      setSkipped(skipped)
      try {
        const source = await load(from, until)
        if (!source) { setMessage('empty'); setResult({ report: preview, estimated: false }); return }
        const report = auditMonth({ ...input, local: source.rows.map(r => ({
          ...r, point: input.meter, kwh: Number(r.kwh.toFixed(6)),
          quality: source.estimated ? 'estimated' : 'measured',
        })) })
        if (skipped) report.reference.provisional = true
        setResult({ report, estimated: source.estimated })
      } catch {
        setMessage('failed')
        setResult({ report: preview, estimated: false })
      }
    } catch { setMessage('error') }
    finally { setBusy(false) }
  }

  return <>
    <button type="button" className={button + ' text-sm'} onClick={() => dialog.current?.showModal()}>{a.open}</button>
    <dialog ref={dialog} aria-label={a.open} className="m-auto w-[min(94vw,58rem)] max-h-[90dvh] overflow-auto bg-slate-950 text-slate-200 rounded-2xl p-4 sm:p-6 text-sm backdrop:bg-black/70">
      <div className="flex justify-between items-center mb-3">
        <h2 className="text-lg font-bold">{a.open}</h2>
        <button className={button} onClick={() => dialog.current?.close()}>{a.close}</button>
      </div>
      <p className="text-slate-400 mb-3">{a.help}</p>
      <fieldset disabled={busy} className="flex flex-wrap items-end gap-3 min-w-0">
        <label className={button + ' cursor-pointer focus-within:ring'}>
          {a.choose}
          <input type="file" className="sr-only" accept=".xlsx,.csv,text/csv" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void select(file)
          }} />
        </label>
        {table && <>
          {months.length > 0 && <label>{a.month} <select className="bg-slate-800 rounded p-2" value={selection || months[0]} onChange={e => { reset(); setSelection(e.target.value) }}>
            {months.map(m => <option key={m}>{m}</option>)}
          </select></label>}
          <span>{table.rows.length} {a.rows}</span>
          <button className="underline" onClick={() => { reset(); setTable(undefined) }}>{a.clear}</button>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
            {(['start','end','energy'] as const).map(key => <label key={key} className="min-w-0">
              {a[key]}
              <select className="block w-full bg-slate-800 rounded p-2" value={table[key]} onChange={e => {
                reset(); setSelection(''); setTable({ ...table, [key]: Number(e.target.value) })
              }}>
                <option value={-1}>{key === 'end' ? a.none : '—'}</option>
                {table.headers.map((h,i) => <option key={i} value={i}>{h || i + 1}</option>)}
              </select>
              <span className="block truncate text-xs text-slate-400">{table.rows[0][table[key]]}</span>
            </label>)}
            {table.end < 0 && <label>{a.interval}
              <select className="block w-full bg-slate-800 rounded p-2" value={minutes} onChange={e => { reset(); setMinutes(Number(e.target.value)) }}>
                <option value={60}>60 min</option><option value={15}>15 min</option>
              </select>
            </label>}
          </div>
          <button className={button} onClick={run} disabled={table.start < 0 || table.energy < 0}>{a.run}</button>
        </>}
      </fieldset>
      <p role="status" className="text-amber-300 mt-2">{busy ? a.busy : message && a[message]}</p>
      {skipped > 0 && <p className="text-amber-300">{a.dst} · {skipped}</p>}
      {result && <Results {...result} locale={locale} excel={excel} skipped={skipped} />}
    </dialog>
  </>
}

const Results = memo(function Results({ report, estimated, locale, excel, skipped }: { excel: boolean; skipped: number; report: Report; estimated: boolean; locale: string }) {
  const { t } = useLanguage()
  const a = t.audit
  const target = usePowerGoals()?.targetKwh ?? null
  const [onlyDiff, setOnlyDiff] = useState(false)
  const { local, reference, rows, month } = report
  const fmt = (n: number | null) => n === null ? '—' : n.toLocaleString(locale, { maximumFractionDigits: 6 })
  const delta = (r: Report['rows'][number]) => r.own.units === null || r.reference.units === null
    ? null : (r.own.units - r.reference.units) / 1e6
  const matched = rows.filter(r => delta(r) !== null)
  const difference = matched.length ? matched.reduce((s,r) => s + (delta(r) ?? 0), 0) : null
  const imported = excel ? a.workbook : 'Elhub'
  const source = estimated ? a.hybrid : a.local
  const above = (key: 'own' | 'reference') => target === null ? null : rows.filter(r => (r[key].units ?? 0) > target * 1e6).length
  function download(json: boolean) {
    const data = json ? JSON.stringify({ month, tariff: report.tariff, thresholdsKw: report.thresholdsKw,
      targetKwh: target, skippedRows: skipped, format: excel ? 'xlsx' : 'csv', local, reference, matchedHours: matched.length, deltaKwh: difference,
      hoursAboveTarget: { local: above('own'), reference: above('reference') },
      hourlyCsv: report.csv }, null, 2) : report.csv
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: json ? 'application/json' : 'text/csv;charset=utf-8' }))
    link.download = 'yggdrasil-' + month + (json ? '.json' : '.csv')
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return <section className="space-y-3 mt-4 tabular-nums">
    <h3 className="font-semibold text-lg">{month} · {a.paired} {matched.length}/{rows.length}</h3>
    <p className="text-xs text-slate-400">{a.rule}{target !== null && ' ' + a.target(fmt(target))}</p>
    <div className="grid sm:grid-cols-2 gap-3">
      {([local, reference]).map((s,i) => <article key={i} className="rounded-xl bg-slate-900 p-3 space-y-1">
        <h4 className="font-bold text-cyan-300">{i ? imported : source} · {s.tier ? t.tierPrefix + ' ' + s.tier : s.averageKw === null ? '—' : a.limit}
          {s.provisional && ' · ' + a.provisional}</h4>
        <div>{a.total} · {s.missingHours === rows.length ? a.gap : fmt(s.availableKwh) + ' kWh'}</div>
        {target !== null && <div>{a.above(fmt(target))} · {s.missingHours === rows.length ? '—' : above(i ? 'reference' : 'own')}</div>}
        <div className="text-xs text-slate-400">{a.missing} · {s.missingHours} / {a.estimate} · {s.estimatedHours}</div>
        <div className="pt-2">{a.peaks} · {fmt(s.averageKw)} kW</div>
        {s.peaks.map(p => <div className="text-xs" key={p.startUtc}>{clock.format(Date.parse(p.startUtc))} · {fmt(p.kwh)} kWh</div>)}
      </article>)}
    </div>
    <p>{a.diff} · {fmt(difference)} kWh {local.tier && reference.tier && local.tier !== reference.tier && <strong className="text-amber-300">{a.change}</strong>}</p>
    <div className="flex gap-2 flex-wrap">
      <button className={button} onClick={() => download(false)}>{a.download}</button>
      <button className={button} onClick={() => download(true)}>{a.save}</button>
      <button className="underline" onClick={() => setOnlyDiff(!onlyDiff)}>{onlyDiff ? a.all : a.mismatches}</button>
    </div>
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-right text-xs whitespace-nowrap">
        <thead className="sticky top-0 bg-slate-800"><tr>{[a.hour, source, imported, 'Δ kWh'].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.filter(r => !onlyDiff || delta(r) !== 0).map(r =>
          <tr key={r.startMs} className="border-b border-slate-800">
            <td className="p-1">{r.local} ({new Date(r.startMs).toISOString().slice(11,16)}Z)</td>
            {[r.own,r.reference].map((v,i) => <td key={i} className="px-2">{fmt(v.units === null ? null : v.units / 1e6)}{v.status.includes('estimated') && ' ~'}</td>)}
            <td className={delta(r) !== 0 ? 'text-amber-300 px-2' : 'px-2'}>{fmt(delta(r))}</td>
          </tr>)}</tbody>
      </table>
    </div>
  </section>
})
