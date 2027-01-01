import { useMemo, useRef, useState } from 'react'
import { Activity } from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatNumberNb, parseNumericState, secondsSince } from '../../utils/format'
import { resample, sensorColors, sensorDecimals, valueAxis, withLive } from '../../utils/sensors'
import { SENSOR_ICONS, useSensorHistory } from '../SensorCard'
import { Shell, Split, useShowcase, type ShowcaseCardProps } from './parts'
import { ShaderCanvas } from './ShaderCanvas'

const BUCKETS = 144
const STEP_MS = 10 * 60000
const CENTER = 160
const INNER = 100
const REACH = 44

const rgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

/** The last 24 hours of a sensor as a clock face around a plasma orb that burns with the current value. */
export function OrbitCard({ entityId, title }: ShowcaseCardProps) {
  const { t, locale } = useLanguage()
  const { states, nowMs, loadHistory, extra } = useShowcase()
  const entity = states[entityId]
  const ids = useMemo(() => [entityId], [entityId])
  const history = useSensorHistory(ids, 24, true, loadHistory)
  const svg = useRef<SVGSVGElement>(null)
  const [picked, setPicked] = useState<number | null>(null)

  const unit = String(entity?.attributes.unit_of_measurement ?? '')
  const decimals = sensorDecimals(entity?.state ?? '', unit)
  const [color] = sensorColors([entity])
  const value = parseNumericState(entity)
  const show = (number: number | null) => formatNumberNb(number, decimals, locale)
  const to = Math.ceil((nowMs + 1) / STEP_MS) * STEP_MS
  const from = to - BUCKETS * STEP_MS
  const { values, axis, stats } = useMemo(() => {
    const points = history.data ? withLive(history.data[entityId] ?? [], entity, to) : []
    const values = resample(points, from, to, BUCKETS)
    const known = values.filter(item => item !== null)
    return {
      values,
      axis: valueAxis(known, unit),
      stats: known.length ? { low: Math.min(...known), high: Math.max(...known), mean: known.reduce((sum, item) => sum + item, 0) / known.length } : null,
    }
  }, [history.data, entity, entityId, unit, from, to])
  const share = (number: number) => Math.min(1, Math.max(0, (number - axis.min) / (axis.max - axis.min)))
  // Midnight on top, like a 24-hour clock.
  const angle = (ts: number) => {
    const date = new Date(ts)
    return ((date.getHours() * 60 + date.getMinutes()) / 1440) * 2 * Math.PI - Math.PI / 2
  }
  const spot = (radius: number, at: number) => [CENTER + radius * Math.cos(at), CENTER + radius * Math.sin(at)]
  const clock = (ts: number) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(ts)

  const follow = (event: React.PointerEvent) => {
    const box = svg.current!.getBoundingClientRect()
    const turn = (Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)
    const wanted = (turn / (2 * Math.PI)) * 1440
    let best = 0
    let distance = Infinity
    for (let i = 0; i < BUCKETS; i++) {
      const date = new Date(from + (i + 0.5) * STEP_MS)
      const off = Math.abs(date.getHours() * 60 + date.getMinutes() - wanted)
      if (Math.min(off, 1440 - off) < distance) { distance = Math.min(off, 1440 - off); best = i }
    }
    setPicked(best)
  }
  const pickedTime = picked === null ? null : from + picked * STEP_MS
  const shown = picked === null ? value : values[picked]
  const Icon = SENSOR_ICONS[String(entity?.attributes.device_class)] ?? Activity
  const age = secondsSince(entity?.last_updated, nowMs)
  const energy = shown === null ? 0 : stats ? share(shown) : 0.5
  const [handX, handY] = spot(INNER + REACH + 4, angle(nowMs))

  return (
    <Shell glow={color} power={value === null ? 0 : 0.35 + energy * 0.5}>
      <div className="flex items-center gap-3 pr-9" title={entityId}>
        <div className="w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0"
          style={{ color: `color-mix(in srgb, ${color} 65%, white)`, borderColor: `color-mix(in srgb, ${color} 45%, transparent)`, background: `color-mix(in srgb, ${color} 18%, transparent)` }}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">{value === null || age === null ? t.unavailable : t.updatedAgo(age)}</p>
        </div>
      </div>
      <Split
        visual={
          <div className="relative w-full max-w-80 aspect-square mx-auto">
            <div className="absolute inset-[19%] rounded-full" style={{ background: `radial-gradient(circle, color-mix(in srgb, ${color} 30%, #020617), #020617 68%, transparent 72%)` }} />
            <ShaderCanvas
              shader="orb" scale={1} spin={0.25 + energy * 1.1} className={`absolute inset-[13%] w-[74%] h-[74%] transition-opacity duration-500 ${value === null ? 'opacity-20' : ''}`}
              input={{ a: [energy, 0, 0, 0], b: [0, 0, 0, 0], low: rgb(color).map(part => part * 0.42) as [number, number, number], high: rgb(color).map(part => part * 0.75 + 0.22) as [number, number, number] }}
            />
            <svg
              ref={svg} viewBox="0 0 320 320" className="absolute inset-0 w-full h-full" style={{ touchAction: 'pan-y' }}
              role="img" aria-label={stats ? `${title}: ${t.sensor.range(show(stats.low), show(stats.high))} ${unit}` : title}
              onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setPicked(null)} onPointerCancel={() => setPicked(null)}
            >
              <circle cx={CENTER} cy={CENTER} r={INNER + REACH + 14} fill="transparent" />
              {values.map((item, i) => {
                const at = angle(from + (i + 0.5) * STEP_MS)
                const [x1, y1] = spot(INNER, at)
                const [x2, y2] = spot(INNER + (item === null ? 1 : 4 + share(item) * (REACH - 4)), at)
                return (
                  <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="2.6" strokeLinecap="round"
                    stroke={item === null ? 'rgba(148,163,184,0.25)' : i === picked ? '#fff' : `color-mix(in srgb, ${color} 78%, white)`}
                    opacity={i === picked || item === null ? 1 : 0.3 + (i / BUCKETS) * 0.7} />
                )
              })}
              {[0, 6, 12, 18].map(hour => {
                const [x, y] = spot(INNER + REACH + 9, (hour / 24) * 2 * Math.PI - Math.PI / 2)
                return <text key={hour} x={x} y={y + 4} textAnchor="middle" fill="#94a3b8" fontSize="11" className="tabular-nums">{String(hour).padStart(2, '0')}</text>
              })}
              {picked === null && <circle cx={handX} cy={handY} r="4.5" fill="#fff" />}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none [text-shadow:0_1px_10px_rgba(2,6,23,0.95),0_0_3px_rgba(2,6,23,0.8)]">
              <span className="text-4xl font-bold text-white tabular-nums tracking-tight leading-none">{show(shown)}</span>
              <span className="text-sm font-semibold text-white mt-1">{unit}</span>
              {pickedTime !== null && <span className="text-xs text-white mt-1 tabular-nums">{clock(pickedTime)}</span>}
            </div>
          </div>
        }
      >
        {stats ? (
          <dl className="grid grid-cols-3 @lg:grid-cols-1 gap-2">
            {([[t.showcase.highest, stats.high], [t.showcase.average, stats.mean], [t.showcase.lowest, stats.low]] as const).map(([name, number]) => (
              <div key={name} className="showcase-panel rounded-xl px-3 py-2.5 @lg:flex items-baseline justify-between">
                <dt className="text-xs text-slate-400">{name}</dt>
                <dd className="text-lg font-semibold text-white tabular-nums whitespace-nowrap">{show(number)} <span className="text-xs font-medium text-slate-400">{unit}</span></dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-xs text-slate-400 text-center">{history.failed ? t.sensor.noHistory : history.data ? '' : t.sensor.loading}</p>}
        {extra && <div className="showcase-panel rounded-xl px-3 py-2.5">{extra}</div>}
        <p className="text-[11px] text-slate-400 text-center @lg:text-left">{t.showcase.orbitHint}</p>
      </Split>
    </Shell>
  )
}
