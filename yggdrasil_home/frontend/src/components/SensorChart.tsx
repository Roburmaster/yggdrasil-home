import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HistoryPoint } from '../types/ha'
import { formatNumberNb } from '../utils/format'
import { resample, valueAxis } from '../utils/sensors'

export interface SensorSeries {
  id: string
  label: string
  unit: string
  decimals: number
  color: string
  points: HistoryPoint[]
}

type Xy = [x: number, y: number]

/** One path per unbroken stretch, so outages show as gaps. */
function stretches(values: (number | null)[], x: (i: number) => number, y: (value: number) => number): Xy[][] {
  const result: Xy[][] = []
  let current: Xy[] | null = null
  values.forEach((value, i) => {
    if (value === null) { current = null; return }
    if (!current) result.push(current = [])
    current.push([x(i), y(value)])
  })
  return result
}
const line = (points: Xy[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
const area = (points: Xy[], base: number) => `${line(points)}L${points.at(-1)![0].toFixed(1)} ${base}L${points[0][0].toFixed(1)} ${base}Z`

function Shapes({ parts, base, color, fill }: { parts: Xy[][]; base: number; color: string; fill?: string }) {
  return parts.map((part, i) => (
    <g key={i}>
      {fill && part.length > 1 && <path d={area(part, base)} fill={fill} />}
      {part.length > 1
        ? <path d={line(part)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        : <circle cx={part[0][0]} cy={part[0][1]} r="1.5" fill={color} />}
    </g>
  ))
}

function Fade({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity="0.38" />
      <stop offset="100%" stopColor={color} stopOpacity="0.02" />
    </linearGradient>
  )
}

/** Small line without axes, for a quick impression below a reading. */
export function Sparkline({ series, from, to }: { series: SensorSeries; from: number; to: number }) {
  const gradient = useId()
  const parts = useMemo(() => {
    const values = resample(series.points, from, to, 60)
    const axis = valueAxis(values.filter(value => value !== null), series.unit)
    return stretches(values, i => (i / 59) * 200, value => 38 - ((value - axis.min) / (axis.max - axis.min)) * 36)
  }, [series.points, series.unit, from, to])
  return (
    <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="w-full h-10 block" aria-hidden="true">
      <defs><Fade id={gradient} color={series.color} /></defs>
      <Shapes parts={parts} base={40} color={series.color} fill={`url(#${gradient})`} />
    </svg>
  )
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height),
    }))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

const HOUR = 3600 * 1000
const PAD = { left: 40, right: 8, top: 8, bottom: 6 }

function timeTicks(from: number, to: number, width: number): number[] {
  const wanted = Math.max(2, Math.floor(width / 70))
  const hours = [1, 2, 3, 6, 12, 24, 48].find(step => (to - from) / (step * HOUR) <= wanted) ?? 48
  const tick = new Date(from)
  tick.setMinutes(0, 0, 0)
  // Step in local time, so labels stay on whole hours and midnights across DST changes.
  tick.setHours(hours >= 24 ? 24 : Math.ceil((tick.getHours() + 1) / hours) * hours)
  const ticks: number[] = []
  while (tick.getTime() < to) {
    ticks.push(tick.getTime())
    tick.setHours(tick.getHours() + hours)
  }
  return ticks
}

/**
 * Full graph. Measurements with the same unit share a panel; other units get their own panel
 * with their own axis on a common timeline, because two scales in one plot mislead.
 */
export function SensorChart({ series, from, to }: { series: SensorSeries[]; from: number; to: number }) {
  const { t, locale } = useLanguage()
  // Every plot is equally large and grows with the card, so the first one is measured.
  const [ref, { width, height }] = useSize()
  const [hover, setHover] = useState<number | null>(null)
  const gradient = useId()

  const plotW = Math.max(1, width - PAD.left - PAD.right)
  const count = Math.max(24, Math.min(240, Math.round(plotW / 3)))
  const units = [...new Set(series.map(item => item.unit))]
  const minHeight = units.length === 1 ? 150 : 92
  const base = height - PAD.bottom
  const long = to - from > 36 * HOUR

  const panels = useMemo(() => units.map(unit => {
    const items = series.filter(item => item.unit === unit).map(item => {
      const inside = item.points.filter((point, i) => (item.points[i + 1]?.ts ?? to) > from && Number.isFinite(point.value))
        .map(point => point.value)
      return {
        ...item,
        values: resample(item.points, from, to, count),
        range: inside.length ? [Math.min(...inside), Math.max(...inside)] : null,
      }
    })
    const axis = valueAxis(items.flatMap(item => item.values.filter(value => value !== null)), unit)
    return { unit, items, axis }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [series, from, to, count])

  const x = (i: number) => PAD.left + ((i + 0.5) / count) * plotW
  const xTime = (ts: number) => PAD.left + ((ts - from) / (to - from)) * plotW
  const ticks = timeTicks(from, to, plotW)
  const clock = (ts: number) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(ts)
  const day = (ts: number) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric' }).format(ts)
  const hoverIndex = hover === null ? null : Math.min(hover, count - 1)
  const hoverTime = hoverIndex === null ? null : from + ((hoverIndex + 0.5) / count) * (to - from)

  const move = (event: React.PointerEvent) => {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left
    setHover(Math.max(0, Math.min(count - 1, Math.floor((left / plotW) * count))))
  }

  return (
    <div
      className="relative select-none flex-1 flex flex-col"
      style={{ touchAction: 'pan-y' }}
      onPointerMove={move}
      onPointerDown={move}
      onPointerLeave={() => setHover(null)}
    >
      {panels.map(({ unit, items, axis }, p) => {
        const y = (value: number) => base - ((value - axis.min) / (axis.max - axis.min)) * (base - PAD.top)
        const yTicks = height > 120 ? axis.ticks : [axis.ticks[0], axis.ticks.at(-1)!]
        return (
          <div key={unit} className={`flex-1 flex flex-col ${p ? 'mt-2.5' : ''}`}>
            <div className="flex flex-col gap-0.5 mb-0.5">
              {items.map(item => {
                const value = hoverIndex === null ? null : item.values[hoverIndex]
                const show = (n: number) => formatNumberNb(n, item.decimals, locale)
                return (
                  <div key={item.id} className="flex items-center justify-between gap-3 text-[11px] text-slate-400">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2.5 h-0.5 rounded-full shrink-0" style={{ background: item.color }} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="tabular-nums shrink-0">
                      {hoverIndex !== null
                        ? <span className="text-slate-100 font-semibold">{value === null ? '—' : `${show(value)} ${unit}`}</span>
                        : item.range && `${show(item.range[0])} – ${show(item.range[1])} ${unit}`}
                    </span>
                  </div>
                )
              })}
            </div>
            <div ref={p ? undefined : ref} className="relative flex-1" style={{ minHeight }}>
            {width > 0 && <svg
              width={width}
              height={height}
              className="absolute inset-0"
              role="img"
              aria-label={items.map(item => `${item.label}${item.range ? `: ${t.sensor.range(
                formatNumberNb(item.range[0], item.decimals, locale), formatNumberNb(item.range[1], item.decimals, locale))} ${unit}` : ''}`).join(', ')}
            >
              <defs>{items.map((item, i) => <Fade key={item.id} id={`${gradient}-${p}-${i}`} color={item.color} />)}</defs>
              {yTicks.map(tick => (
                <g key={tick}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="rgba(148,163,184,0.13)" />
                  <text x={PAD.left - 7} y={y(tick) + 3.5} textAnchor="end" fill="#7c8ba1" fontSize="10.5" className="tabular-nums">
                    {new Intl.NumberFormat(locale, { maximumFractionDigits: axis.decimals, useGrouping: false }).format(tick)}
                  </text>
                </g>
              ))}
              {items.map((item, i) => {
                const parts = stretches(item.values, x, y)
                const value = hoverIndex === null ? null : item.values[hoverIndex]
                return (
                  <g key={item.id}>
                    <Shapes parts={parts} base={base} color={item.color} fill={items.length === 1 ? `url(#${gradient}-${p}-${i})` : undefined} />
                    {hoverIndex !== null && value !== null && (
                      <circle cx={x(hoverIndex)} cy={y(value)} r="4.5" fill={item.color} stroke="#111827" strokeWidth="2" />
                    )}
                  </g>
                )
              })}
              {hoverIndex !== null && (
                <line x1={x(hoverIndex)} x2={x(hoverIndex)} y1={PAD.top} y2={base} stroke="rgba(226,232,240,0.35)" />
              )}
            </svg>}
            </div>
          </div>
        )
      })}
      <div className="relative h-4 text-[10.5px] text-[#7c8ba1] tabular-nums">
        {width > 0 && (hoverTime !== null && hoverIndex !== null ? (
          <span
            className="absolute -translate-x-1/2 whitespace-nowrap text-slate-100 font-medium"
            style={{ left: Math.max(44, Math.min(width - 44, x(hoverIndex))) }}
          >
            {long ? `${day(hoverTime)} ${clock(hoverTime)}` : clock(hoverTime)}
          </span>
        ) : ticks.filter(tick => xTime(tick) > PAD.left + 12 && xTime(tick) < width - 18).map(tick => (
          <span key={tick} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: xTime(tick) }}>
            {long && new Date(tick).getHours() === 0 ? day(tick) : clock(tick)}
          </span>
        )))}
      </div>
    </div>
  )
}
