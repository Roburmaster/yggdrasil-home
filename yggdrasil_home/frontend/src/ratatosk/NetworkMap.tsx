import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ExternalLink, Maximize2, Minus, Plus, PlusCircle, RefreshCw, ScanLine } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { buildGraph, layoutGraph, linkLqi, lqiTone, summarize, type MapLink, type MapNode, type Role, type Tone } from './model'
import { ratatoskButton } from './ui'
import type { RatatoskApi, ZhaDevice } from './types'

interface Props {
  api: RatatoskApi
  devices: ZhaDevice[] | null
  state: 'idle' | 'loading' | 'missing' | 'error'
  areaName: Map<string, string>
  focus: string | null
  onFocus: (ieee: string | null) => void
  onReload: () => Promise<void>
  onPairVia: (ieee: string) => void
}

const WIDTH = 1000
const HEIGHT = 700
export const TONE_COLOR: Record<Tone, string> = { good: '#34d399', fair: '#fbbf24', weak: '#fb7185', unknown: '#64748b' }
const ROLE_RADIUS: Record<Role, number> = { coordinator: 16, router: 11, end: 7 }
const ROLE_FILL: Record<Role, string> = { coordinator: '#a78bfa', router: '#22d3ee', end: '#cbd5e1' }

export default function NetworkMap({ api, devices, state, areaName, focus, onFocus, onReload, onPairVia }: Props) {
  const { t, locale } = useLanguage()
  const r = t.ratatosk
  const [role, setRole] = useState<'all' | 'router' | 'end'>('all')
  const [weakOnly, setWeakOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [scan, setScan] = useState<'idle' | 'confirm' | 'busy' | 'done' | 'failed'>('idle')
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const moved = useRef(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])

  const graph = useMemo(() => buildGraph(devices ?? []), [devices])
  const positions = useMemo(() => layoutGraph(graph, WIDTH, HEIGHT), [graph])
  const summary = useMemo(() => summarize(graph), [graph])
  const selected = graph.nodes.find(n => n.id === focus) ?? null

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const weakIds = new Set<string>()
    for (const link of graph.links) {
      if (lqiTone(linkLqi(link)) === 'weak') { weakIds.add(link.source); weakIds.add(link.target) }
    }
    return new Set(graph.nodes.filter(n =>
      (role === 'all' || n.role === role || n.role === 'coordinator') &&
      (!weakOnly || weakIds.has(n.id) || lqiTone(n.lqi) === 'weak' || n.role === 'coordinator') &&
      (!q || n.name.toLowerCase().includes(q) || n.model.toLowerCase().includes(q) || n.id.includes(q))
    ).map(n => n.id))
  }, [graph, role, weakOnly, query])

  const nameOf = useMemo(() => new Map(graph.nodes.map(n => [n.id, n.name])), [graph])

  async function runScan() {
    setScan('busy')
    try {
      await api.zhaScan()
      await onReload()
      if (mounted.current) setScan('done')
    } catch {
      if (mounted.current) setScan('failed')
    }
  }

  const zoom = useCallback((factor: number) => {
    setView(v => {
      const k = Math.min(4, Math.max(0.5, v.k * factor))
      // Keep the centre of the picture fixed.
      const cx = WIDTH / 2
      const cy = HEIGHT / 2
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }
    })
  }, [])

  // Attach native non-passive wheel listener so zooming never scrolls the host page.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return undefined
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [zoom, graph.nodes.length])

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
    moved.current = false
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const rect = svgRef.current?.getBoundingClientRect()
    const scale = rect && rect.width ? WIDTH / rect.width : 1
    const dx = (e.clientX - d.x) * scale
    const dy = (e.clientY - d.y) * scale
    if (Math.abs(dx) + Math.abs(dy) > 3) { d.moved = true; moved.current = true }
    if (d.moved) setView(v => ({ ...v, x: d.vx + dx, y: d.vy + dy }))
  }

  function endDrag() {
    drag.current = null
  }

  if (state === 'missing') return <p className="text-sm text-amber-200">{r.zhaMissing}</p>
  if (state === 'error' && !devices) {
    return (
      <div className="flex items-center gap-3 text-sm text-rose-200">
        {r.loadFailed}
        <button type="button" className={ratatoskButton} onClick={() => void onReload()}>
          <RefreshCw className="w-3.5 h-3.5" /> {r.retry}
        </button>
      </div>
    )
  }
  if (!devices) return <p className="text-sm text-slate-400">{r.waiting}</p>

  const chips: Array<[string, number, string]> = [
    [r.summaryTotal, summary.total, 'text-white'],
    [r.summaryRouters, summary.routers, 'text-cyan-300'],
    [r.summaryEnd, summary.ends, 'text-slate-200'],
    [r.summaryOffline, summary.offline, summary.offline ? 'text-rose-300' : 'text-slate-400'],
    [r.summaryWeak, summary.weakLinks, summary.weakLinks ? 'text-rose-300' : 'text-slate-400'],
    [r.summaryIsolated, summary.isolated, summary.isolated ? 'text-amber-300' : 'text-slate-400'],
  ]
  const highlighted = (link: MapLink) => !selected || link.source === selected.id || link.target === selected.id

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {chips.map(([label, value, tone]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-1.5">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`text-sm font-bold tabular-nums ${tone}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={role} onChange={e => setRole(e.target.value as typeof role)}
          className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white" aria-label={r.filterAll}>
          <option value="all">{r.filterAll}</option>
          <option value="router">{r.filterRouters}</option>
          <option value="end">{r.filterEnd}</option>
        </select>
        <label className="text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={weakOnly} onChange={e => setWeakOnly(e.target.checked)} /> {r.weakOnly}
        </label>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder={r.search}
          className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white w-40" />
        <div className="flex-1" />
        <button type="button" className={ratatoskButton} disabled={state === 'loading' || scan === 'busy'} onClick={() => void onReload()}>
          <RefreshCw className={`w-3.5 h-3.5 ${state === 'loading' ? 'animate-spin' : ''}`} /> {r.refresh}
        </button>
        {scan === 'confirm' ? (
          <span className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2 py-1">
            <span className="text-[11px] text-amber-100 max-w-72">{r.scanWarning}</span>
            <button type="button" className={ratatoskButton} onClick={() => void runScan()}>{r.scanStart}</button>
            <button type="button" className={ratatoskButton} onClick={() => setScan('idle')}>{r.cancel}</button>
          </span>
        ) : (
          <button type="button" className={ratatoskButton} disabled={scan === 'busy'} onClick={() => setScan('confirm')}>
            <ScanLine className="w-3.5 h-3.5" /> {scan === 'busy' ? r.scanning : r.scan}
          </button>
        )}
        {scan === 'done' && <span className="text-[11px] text-emerald-300">{r.scanDone}</span>}
        {scan === 'failed' && <span className="text-[11px] text-rose-300">{r.scanFailed}</span>}
      </div>

      {graph.nodes.length === 0 ? (
        <p className="text-sm text-slate-400">{r.emptyMap}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[1fr_18rem]">
          <div className="relative rounded-xl border border-slate-800 bg-slate-950/70 overflow-hidden">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="w-full h-auto touch-none select-none cursor-grab active:cursor-grabbing"
              role="img"
              aria-label={r.tabMap}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerLeave={endDrag}
              onClick={() => { if (!moved.current) onFocus(null) }}
            >
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {graph.links.map(link => {
                  const a = positions.get(link.source)
                  const b = positions.get(link.target)
                  if (!a || !b || !visible.has(link.source) || !visible.has(link.target)) return null
                  const lqi = linkLqi(link)
                  const on = highlighted(link)
                  return (
                    <line key={link.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                      stroke={TONE_COLOR[lqiTone(lqi)]}
                      strokeWidth={(on && selected ? 3 : 1.6) / Math.sqrt(view.k)}
                      strokeDasharray={link.kind === 'mesh' ? '6 5' : undefined}
                      opacity={on ? 0.9 : 0.12}>
                      <title>{`${nameOf.get(link.source)} ↔ ${nameOf.get(link.target)} · LQI ${link.lqiForward ?? '?'} / ${link.lqiBack ?? '?'}`}</title>
                    </line>
                  )
                })}
                {graph.nodes.map(node => {
                  const p = positions.get(node.id)
                  if (!p || !visible.has(node.id)) return null
                  const isSelected = node.id === selected?.id
                  const dim = selected && !isSelected && !graph.links.some(l => highlighted(l) && (l.source === node.id || l.target === node.id))
                  const radius = ROLE_RADIUS[node.role]
                  const showLabel = node.role !== 'end' || view.k >= 1.6 || isSelected
                  return (
                    <g key={node.id} transform={`translate(${p.x} ${p.y})`} opacity={dim ? 0.25 : 1}
                      className="cursor-pointer"
                      onClick={e => { e.stopPropagation(); if (!moved.current) onFocus(node.id) }}>
                      <circle r={radius + 4} fill="none" stroke={isSelected ? '#facc15' : 'transparent'} strokeWidth={2} />
                      <circle r={radius} fill={ROLE_FILL[node.role]}
                        stroke={!node.available ? '#f43f5e' : TONE_COLOR[lqiTone(node.lqi)]}
                        strokeWidth={2.5}
                        strokeDasharray={node.isolated && node.role !== 'coordinator' ? '3 3' : undefined} />
                      {showLabel && (
                        <text y={radius + 13} textAnchor="middle" className="fill-slate-200" fontSize={12 / Math.sqrt(view.k)}>
                          {node.name.length > 28 ? node.name.slice(0, 27) + '…' : node.name}
                        </text>
                      )}
                      <title>{node.name}</title>
                    </g>
                  )
                })}
              </g>
            </svg>
            <div className="absolute top-2 right-2 flex flex-col gap-1">
              {[
                { label: r.zoomIn, icon: Plus, run: () => zoom(1.25) },
                { label: r.zoomOut, icon: Minus, run: () => zoom(0.8) },
                { label: r.zoomReset, icon: Maximize2, run: () => setView({ x: 0, y: 0, k: 1 }) },
              ].map(({ label, icon: Icon, run }) => (
                <button key={label} type="button" title={label} aria-label={label} onClick={run}
                  className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-300 hover:text-white cursor-pointer">
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>
            <Legend />
          </div>
          <Details node={selected} graph={graph.links} nameOf={nameOf} areaName={areaName} api={api}
            locale={locale} onFocus={onFocus} onPairVia={onPairVia} />
        </div>
      )}
    </div>
  )
}

function Legend() {
  const { t } = useLanguage()
  const r = t.ratatosk
  const tones: Array<[Tone, string]> = [['good', r.legendGood], ['fair', r.legendFair], ['weak', r.legendWeak], ['unknown', r.legendUnknown]]
  const roles: Array<[Role, string]> = [['coordinator', r.roleCoordinator], ['router', r.roleRouter], ['end', r.roleEnd]]
  return (
    <div className="absolute bottom-2 left-2 rounded-lg bg-slate-900/85 border border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 flex flex-col gap-1">
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {roles.map(([role, label]) => (
          <span key={role} className="flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: ROLE_FILL[role] }} />{label}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {tones.map(([tone, label]) => (
          <span key={tone} className="flex items-center gap-1">
            <span className="inline-block w-3 h-0.5" style={{ background: TONE_COLOR[tone] }} />{label}
          </span>
        ))}
        <span className="text-slate-400">{r.legendMesh}</span>
      </div>
    </div>
  )
}

interface DetailsProps {
  node: MapNode | null
  graph: MapLink[]
  nameOf: Map<string, string>
  areaName: Map<string, string>
  api: RatatoskApi
  locale: string
  onFocus: (ieee: string) => void
  onPairVia: (ieee: string) => void
}

function Details({ node, graph, nameOf, areaName, api, locale, onFocus, onPairVia }: DetailsProps) {
  const { t } = useLanguage()
  const r = t.ratatosk
  if (!node) return <aside className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-400">{r.selectHint}</aside>
  const roleLabel = node.role === 'coordinator' ? r.roleCoordinator : node.role === 'router' ? r.roleRouter : r.roleEnd
  const neighbours = graph
    .filter(l => l.source === node.id || l.target === node.id)
    .map(l => {
      const other = l.source === node.id ? l.target : l.source
      // "their view of us" and "our view of them"
      const fromUs = l.source === node.id ? l.lqiForward : l.lqiBack
      const toUs = l.source === node.id ? l.lqiBack : l.lqiForward
      return { id: other, link: l, fromUs, toUs }
    })
    .sort((a, b) => (linkLqi(b.link) ?? -1) - (linkLqi(a.link) ?? -1))
  const url = node.deviceId ? api.deviceUrl?.(node.deviceId) ?? null : null
  const lastSeen = node.lastSeen && !Number.isNaN(Date.parse(node.lastSeen))
    ? new Date(node.lastSeen).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
    : null
  return (
    <aside className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs flex flex-col gap-2">
      <div>
        <p className="text-sm font-semibold text-white break-words">{node.name}</p>
        <p className="text-slate-400">{roleLabel}{node.areaId && areaName.get(node.areaId) ? ' · ' + areaName.get(node.areaId) : ''}</p>
        <p className="text-slate-500">{[node.manufacturer, node.model].filter(Boolean).join(' · ')}</p>
        {!node.available && <p className="text-rose-300">{r.offline}</p>}
        {node.isolated && node.role !== 'coordinator' && <p className="text-amber-300">{r.isolated}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-1">
        <dt className="text-slate-500">{r.lqi}</dt>
        <dd className="tabular-nums" style={{ color: TONE_COLOR[lqiTone(node.lqi)] }}>{node.lqi ?? '–'}</dd>
        <dt className="text-slate-500">{r.rssi}</dt>
        <dd className="tabular-nums text-slate-200">{node.rssi !== null ? `${node.rssi} dBm` : '–'}</dd>
        {lastSeen && <>
          <dt className="text-slate-500">{r.lastSeen}</dt>
          <dd className="text-slate-200">{lastSeen}</dd>
        </>}
      </dl>
      <div>
        <p className="text-slate-400 font-semibold mb-1">{r.neighbours}</p>
        {neighbours.length === 0 ? <p className="text-slate-500">{r.noNeighbours}</p> : (
          <ul className="flex flex-col gap-0.5 max-h-56 overflow-auto">
            {neighbours.map(n => (
              <li key={n.id}>
                <button type="button" onClick={() => onFocus(n.id)}
                  className="w-full flex justify-between gap-2 rounded px-1 py-0.5 hover:bg-slate-800 cursor-pointer text-left">
                  <span className="truncate text-slate-200">{nameOf.get(n.id)}</span>
                  <span className="tabular-nums shrink-0" style={{ color: TONE_COLOR[lqiTone(linkLqi(n.link))] }}>
                    {n.fromUs ?? '?'} / {n.toUs ?? '?'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {node.role !== 'end' && (
          <button type="button" className={ratatoskButton} onClick={() => onPairVia(node.id)}>
            <PlusCircle className="w-3.5 h-3.5" /> {r.pairVia}
          </button>
        )}
        {url && (
          <a href={url} target={url.startsWith('/') ? '_top' : '_blank'} rel="noopener noreferrer" className={ratatoskButton}>
            <ExternalLink className="w-3.5 h-3.5" /> {r.openInHa}
          </a>
        )}
      </div>
    </aside>
  )
}
