import { memo, useMemo, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import { usePowerGoals } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import { useCardTitle } from './CardTitle'
import { useSize } from '../hooks/useSize'
import type { HistoryPoint } from '../types/ha'
import { formatNumberNb, formatTimeShort } from '../utils/format'

interface PowerChartProps {
  totalPoints: HistoryPoint[]
  tvRoomPoints: HistoryPoint[]
  hoursBack: number
  onChangeHours: (hours: number) => void
  loading: boolean
  onRefresh: () => void
}

const HOUR_OPTIONS = [6, 12, 24] as const

export const PowerChart = memo(function PowerChart({
  totalPoints,
  tvRoomPoints,
  hoursBack,
  onChangeHours,
  loading,
  onRefresh,
}: PowerChartProps) {
  const { t, locale } = useLanguage()
  const cardTitle = useCardTitle(t.powerHistory)
  const limitW = usePowerGoals()?.limitW
  const [showTvOverlay, setShowTvOverlay] = useState(true)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  // The chart fills the card, so the text keeps its size when the card does not.
  const [plot, { width, height }] = useSize<HTMLDivElement>({ width: 760, height: 250 })
  const padL = 48
  const padR = 16
  const padT = 18
  const padB = 30
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const stats = useMemo(() => {
    if (totalPoints.length === 0) {
      return { min: null, max: null, avg: null }
    }
    let min = Infinity
    let max = -Infinity
    let sum = 0
    for (const p of totalPoints) {
      if (p.value < min) min = p.value
      if (p.value > max) max = p.value
      sum += p.value
    }
    return {
      min,
      max,
      avg: sum / totalPoints.length,
    }
  }, [totalPoints])

  const { minTs, maxTs, maxY, totalCoords, tvCoords, yTicks, xTicks } = useMemo(() => {
    const now = Date.now()
    const fallbackStart = now - hoursBack * 3600 * 1000
    const firstTs = totalPoints[0]?.ts ?? fallbackStart
    const lastTs = totalPoints[totalPoints.length - 1]?.ts ?? now
    const startTs = Math.min(firstTs, fallbackStart)
    const endTs = Math.max(lastTs, now)
    const spanTs = Math.max(60_000, endTs - startTs)

    const peakVal = Math.max((limitW ?? 0) * 1.1, ...(totalPoints.map((p) => p.value)), 1000)
    const yCeil = Math.ceil(peakVal / 1000) * 1000

    const toX = (ts: number) => padL + ((ts - startTs) / spanTs) * plotW
    const toY = (v: number) => padT + plotH - (Math.max(0, Math.min(yCeil, v)) / yCeil) * plotH

    const tCoords = totalPoints.map((p) => ({
      x: toX(p.ts),
      y: toY(p.value),
      ts: p.ts,
      value: p.value,
    }))

    const tvC = tvRoomPoints.map((p) => ({
      x: toX(p.ts),
      y: toY(p.value),
      ts: p.ts,
      value: p.value,
    }))

    const yTickCount = 4
    const yT: Array<{ val: number; y: number }> = []
    for (let i = 0; i <= yTickCount; i++) {
      const val = Math.round((yCeil / yTickCount) * i)
      yT.push({ val, y: toY(val) })
    }

    const xTickCount = Math.max(1, Math.min(6, Math.floor(plotW / 62)))
    const xT: Array<{ label: string; x: number }> = []
    for (let i = 0; i <= xTickCount; i++) {
      const ts = startTs + (spanTs / xTickCount) * i
      xT.push({ label: formatTimeShort(ts), x: toX(ts) })
    }

    return {
      minTs: startTs,
      maxTs: endTs,
      maxY: yCeil,
      totalCoords: tCoords,
      tvCoords: tvC,
      yTicks: yT,
      xTicks: xT,
    }
  }, [totalPoints, tvRoomPoints, hoursBack, plotW, plotH, limitW])

  const totalLinePath = useMemo(() => {
    if (totalCoords.length === 0) return ''
    return totalCoords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')
  }, [totalCoords])

  const totalAreaPath = useMemo(() => {
    if (totalCoords.length < 2) return ''
    const baseY = (padT + plotH).toFixed(1)
    const first = totalCoords[0]
    const last = totalCoords[totalCoords.length - 1]
    return `${totalLinePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`
  }, [totalCoords, totalLinePath, plotH])

  const tvLinePath = useMemo(() => {
    if (tvCoords.length === 0) return ''
    return tvCoords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')
  }, [tvCoords])

  const limitY = padT + plotH - ((limitW ?? 0) / maxY) * plotH

  const hoveredPoint = hoverIdx !== null ? totalCoords[hoverIdx] ?? null : null

  // Finn nærmeste TV-rom punkt for tooltip
  const hoveredTvVal = useMemo(() => {
    if (!hoveredPoint || tvCoords.length === 0) return null
    let closest = tvCoords[0]
    let minDiff = Math.abs(closest.ts - hoveredPoint.ts)
    for (const pt of tvCoords) {
      const diff = Math.abs(pt.ts - hoveredPoint.ts)
      if (diff < minDiff) {
        minDiff = diff
        closest = pt
      }
    }
    return minDiff < 15 * 60 * 1000 ? closest.value : null
  }, [hoveredPoint, tvCoords])

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (totalCoords.length === 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = ((e.clientX - rect.left) / rect.width) * width
    const targetTs = minTs + ((relX - padL) / plotW) * (maxTs - minTs)
    let bestIdx = 0
    let bestDist = Infinity
    for (let i = 0; i < totalCoords.length; i++) {
      const d = Math.abs(totalCoords[i].ts - targetTs)
      if (d < bestDist) {
        bestDist = d
        bestIdx = i
      }
    }
    setHoverIdx(bestIdx)
  }

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col flex-1">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pr-8">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{cardTitle}</h2>
            <p className="text-xs text-slate-400">{t.powerHistorySub(hoursBack)}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowTvOverlay((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
              showTvOverlay
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                : 'bg-slate-900/60 border-slate-700/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.tvRoomHeater}
          </button>

          <div className="flex bg-slate-900/80 border border-slate-800 rounded-lg p-0.5">
            {HOUR_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onChangeHours(h)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                  hoursBack === h
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {h}t
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-lg bg-slate-900/80 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Statistikk-rad */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="rounded-xl bg-slate-900/55 border border-slate-800/80 px-3 py-2">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">{t.min}</div>
          <div className="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
            {formatNumberNb(stats.min, 0, locale)} <span className="text-xs font-normal text-slate-400">W</span>
          </div>
        </div>
        <div className="rounded-xl bg-slate-900/55 border border-slate-800/80 px-3 py-2">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">{t.avg}</div>
          <div className="text-sm font-semibold text-cyan-300 tabular-nums mt-0.5">
            {formatNumberNb(stats.avg, 0, locale)} <span className="text-xs font-normal text-slate-400">W</span>
          </div>
        </div>
        <div className="rounded-xl bg-slate-900/55 border border-slate-800/80 px-3 py-2">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">{t.peak}</div>
          <div
            className={`text-sm font-semibold tabular-nums mt-0.5 ${
              limitW !== undefined && (stats.max ?? 0) > limitW ? 'text-rose-400' : 'text-slate-100'
            }`}
          >
            {formatNumberNb(stats.max, 0, locale)} <span className="text-xs font-normal text-slate-400">W</span>
          </div>
        </div>
      </div>

      {/* Graf */}
      <div ref={plot} className="relative w-full flex-1 min-h-[200px]">
        {totalCoords.length < 2 ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-slate-900/40 border border-dashed border-slate-800 text-sm text-slate-400">
            {loading ? t.loadingHistory : t.noHistory}
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="absolute inset-0 w-full h-full select-none touch-none"
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerMove}
            onPointerLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="powerAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--ygg-accent, #22d3ee)' }} stopOpacity="0.32" />
                <stop offset="100%" style={{ stopColor: 'var(--ygg-accent, #22d3ee)' }} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horisontale rutenettlinjer */}
            {yTicks.map((t) => (
              <g key={t.val}>
                <line
                  x1={padL}
                  y1={t.y}
                  x2={width - padR}
                  y2={t.y}
                  stroke="rgba(148, 163, 184, 0.1)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={t.y + 3.5}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="10.5"
                  className="tabular-nums"
                >
                  {t.val >= 1000 ? `${(t.val / 1000).toFixed(t.val % 1000 === 0 ? 0 : 1)}k` : t.val}
                </text>
              </g>
            ))}

            {limitW !== undefined && limitW <= maxY && (
              <g>
                <line
                  x1={padL}
                  y1={limitY}
                  x2={width - padR}
                  y2={limitY}
                  stroke="#f43f5e"
                  strokeOpacity="0.65"
                  strokeWidth="1.25"
                  strokeDasharray="5 5"
                />
                <text
                  x={width - padR - 4}
                  y={limitY - 5}
                  textAnchor="end"
                  fill="#fb7185"
                  fontSize="10"
                  fontWeight="600"
                >
                  {t.limitLine(formatNumberNb(limitW, 0, locale))}
                </text>
              </g>
            )}

            {/* Total effekt område + linje */}
            <path d={totalAreaPath} fill="url(#powerAreaGrad)" />
            <path d={totalLinePath} fill="none" stroke="var(--ygg-accent, #22d3ee)" strokeWidth="2.2" strokeLinejoin="round" />

            {/* TV-rom ovn overlegg */}
            {showTvOverlay && tvLinePath && (
              <path
                d={tvLinePath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.7"
                strokeOpacity="0.85"
                strokeLinejoin="round"
              />
            )}

            {/* X-akse tidsstempler */}
            {xTicks.map((t, i) => (
              <text
                key={`${t.label}-${i}`}
                x={t.x}
                y={height - 8}
                textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                fill="#64748b"
                fontSize="10.5"
                className="tabular-nums"
              >
                {t.label}
              </text>
            ))}

            {/* Interaktiv markør ved hover/touch */}
            {hoveredPoint && (
              <g>
                <line
                  x1={hoveredPoint.x}
                  y1={padT}
                  x2={hoveredPoint.x}
                  y2={padT + plotH}
                  stroke="rgba(226, 232, 240, 0.35)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={hoveredPoint.x}
                  cy={hoveredPoint.y}
                  r="5"
                  fill="#0b1120"
                  stroke="var(--ygg-accent, #22d3ee)"
                  strokeWidth="2.5"
                />
              </g>
            )}
          </svg>
        )}
      </div>

      <div>

        {/* Flytende inspeksjonsboks */}
        {hoveredPoint && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700/70 text-xs">
            <span className="text-slate-400 tabular-nums">
              {t.atClock} {formatTimeShort(hoveredPoint.ts)}
            </span>
            <div className="flex items-center gap-4 tabular-nums">
              <span className="text-cyan-300 font-semibold">
                {t.totalShort}: {formatNumberNb(hoveredPoint.value, 0, locale)} W
              </span>
              {showTvOverlay && hoveredTvVal !== null && (
                <span className="text-amber-300 font-medium">
                  {t.tvRoomHeater}: {formatNumberNb(hoveredTvVal, 0, locale)} W
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
})
