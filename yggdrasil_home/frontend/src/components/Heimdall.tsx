import { useEffect, useMemo, useRef, useState } from 'react'
import { cardEntityIds } from '../utils/sensors'
import { Download, ScanLine, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { loadFloorplan } from '../hooks/useFloorplan'
import type { EntityBindings } from '../config/haEntities'
import type { DashboardViewConfig } from '../types/layout'
import type { HAEntityState, HAAutomationTraceSummary } from '../types/ha'
import { categories, diagnose, graphReferences, reference, traceFailures, type Finding, type References } from '../utils/heimdall'
import { listVanaheimGraphs, loadVanaheimGraph } from '../vanaheim/services/vanaheimApi'

interface Props {
  states: Record<string, HAEntityState>
  views: DashboardViewConfig[]
  bindings: EntityBindings
  minute: number
  demo: boolean
  traces: () => Promise<HAAutomationTraceSummary[]>
  openHouse: () => void
}

function download(rows: Finding[], checked: string, demo: boolean) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({
    generated: new Date(), demo, automationScan: checked, findings: rows,
  }, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'heimdall.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

const button = 'rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold hover:border-cyan-400 cursor-pointer disabled:opacity-50 inline-flex items-center gap-2 transition'
export default function Heimdall({ states, views, bindings, minute, demo, traces, openHouse }: Props) {
  const { t, locale } = useLanguage()
  const h = t.heimdall
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState(false)
  const [scan, setScan] = useState<{ refs: References; errors: Finding[]; time: Date; failed: string[] }>()
  const [plan] = useState(loadFloorplan)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const refs = useMemo(() => {
    const map: References = new Map()
    for (const id of Object.values(bindings)) reference(map, id, h.setup)
    for (const view of views) for (const card of view.cards) {
      for (const id of cardEntityIds(card)) reference(map, id, view.name)
    }
    for (const floor of plan.floors) for (const node of floor.nodes) {
      for (const id of [node.entityId, node.linkedControlEntityId]) reference(map, id, floor.name + ' · ' + node.label)
    }
    for (const [id, names] of scan?.refs ?? []) for (const name of names) reference(map, id, name)
    return map
  }, [plan, views, bindings, h, scan])

  async function check() {
    if (busy) return
    setBusy(true)
    try {
      const nextRefs: References = new Map()
      const failed: string[] = []
      let errors: Finding[] = []
      try { errors = traceFailures(await traces(), states) } catch { failed.push('HA') }
      try {
        for (const item of await listVanaheimGraphs()) {
          try { graphReferences(nextRefs, (await loadVanaheimGraph(item.id)).graph) }
          catch { failed.push(item.name) }
        }
      } catch { failed.push(t.navVanaheim) }
      if (mountedRef.current) setScan({ refs: nextRefs, errors, failed, time: new Date() })
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const rows = useMemo(() => [...diagnose(states, refs, minute * 60000), ...(scan?.errors ?? [])]
    .sort((a, b) => categories.indexOf(a.kind) - categories.indexOf(b.kind) || a.name.localeCompare(b.name)),
    [states, refs, minute, scan])
  const visible = rows.filter(r => (filter === 'all' || filter === r.kind) &&
    [r.name, r.id, ...r.sources].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const checked = scan ? scan.time.toLocaleString(locale) + (scan.failed.length ? ' · ' + h.failed + ' ' + scan.failed.join(', ') : '') : h.unchecked
  return (
    <section className="glass-card rounded-2xl p-4 md:p-6 space-y-5 min-w-0">
      <div className="flex flex-wrap justify-between gap-3 items-center">
        <h2 className="flex items-center gap-3 text-xl font-bold"><ShieldCheck className="text-teal-300" />{h.title}</h2>
        <button type="button" className={button} onClick={() => download(rows, checked, demo)}><Download size={15}/>{h.export}</button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[[h.entities, Object.keys(states).length], [h.affected, new Set(rows.filter(r => r.kind !== 'automation').map(r => r.id)).size],
          [h.battery, rows.filter(r => r.kind === 'battery').length], [h.missing, rows.filter(r => r.kind === 'missing').length]].map(([label, count]) =>
          <div key={label} className="bg-slate-950/50 rounded-xl border border-slate-800 p-4">
            <div className="text-2xl font-semibold text-teal-200 tabular-nums">{count}</div>
            <div className="text-xs text-slate-300">{label}</div>
          </div>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!demo && <button type="button" className={button} disabled={busy} onClick={check}><ScanLine size={15}/>{busy ? h.busy : h.scan}</button>}
        <button type="button" className={button} onClick={openHouse}>{t.navFloorplan} →</button>
        {!demo && <span className="text-xs text-slate-400 break-all">{checked}</span>}
      </div>
      <p className="text-xs text-slate-400 leading-relaxed">{h.note}</p>
      <div className="flex flex-wrap gap-2">
        <input className="flex-1 min-w-0 rounded-xl bg-slate-950 p-3 text-sm" aria-label={h.search} placeholder={h.search} value={query} onChange={e => setQuery(e.target.value)}/>
        <select className="rounded-xl bg-slate-950 p-3 text-sm max-w-full" aria-label={h.all} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">{h.all} ({rows.length})</option>
          {categories.map(k => <option key={k} value={k}>{h[k]} ({rows.filter(r => r.kind === k).length})</option>)}
        </select>
      </div>
      {!visible.length && <p className="text-sm text-center py-6 text-slate-300">{rows.length ? h.noMatch : h.clear}</p>}
      <ul className="divide-y divide-slate-800">
        {visible.map(r => <li key={r.id + ':' + r.kind} className="py-4 flex flex-wrap gap-3 items-start">
          <div className="flex-1 min-w-[min(100%,15rem)] break-words">
            <div className="text-sm font-semibold">{r.name}</div>
            {r.name !== r.id && <code className="text-xs text-slate-400 break-all">{r.id}</code>}
            <div className="text-xs text-cyan-300">{r.sources.join(' · ')}</div>
          </div>
          <div className="flex-1 min-w-[min(100%,16rem)]">
            <div className="flex items-center gap-2 text-sm text-amber-300"><TriangleAlert size={14}/>{h[r.kind]} {r.detail}</div>
            <p className="mt-1 text-xs text-slate-400">{h.help[r.kind]}</p>
          </div>
        </li>)}
      </ul>
    </section>
  )
}
