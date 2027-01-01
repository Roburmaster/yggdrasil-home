import type { ReactNode } from 'react'
import { useTheme } from '../theme/ThemeContext'
import { dialLook } from '../theme/themeConfig'

export interface GaugeMarker {
  value: number
  label: string
  /** What the level means. */
  name?: string
  color: string
}

export interface ArcGaugeProps {
  title: string
  subtitle?: string
  value: number | null
  displayValue: string
  unit: string
  min?: number
  max: number
  tone: 'emerald' | 'cyan' | 'amber' | 'rose'
  markers?: GaugeMarker[]
  footer?: ReactNode
  badge?: ReactNode
}

const TONE_MAP = {
  emerald: {
    stroke: '#10b981',
    glow: 'rgba(16, 185, 129, 0.38)',
    text: 'text-emerald-400',
  },
  cyan: {
    stroke: 'var(--ygg-accent, #22d3ee)',
    glow: 'rgba(var(--ygg-accent-rgb, 34, 211, 238), 0.35)',
    text: 'text-cyan-300',
  },
  amber: {
    stroke: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.42)',
    text: 'text-amber-400',
  },
  rose: {
    stroke: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.45)',
    text: 'text-rose-400',
  },
} as const

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle)
  const end = polarToCartesian(cx, cy, r, startAngle)
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1'
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
}

export function ArcGauge({
  title,
  subtitle,
  value,
  displayValue,
  unit,
  min = 0,
  max,
  tone,
  markers = [],
  footer,
  badge,
}: ArcGaugeProps) {
  const cx = 140
  const cy = 128
  const r = 98
  const startAngle = -125
  const endAngle = 125
  const sweep = endAngle - startAngle

  const clamped = value === null ? min : Math.max(min, Math.min(max, value))
  const ratio = max > min ? (clamped - min) / (max - min) : 0
  const activeEnd = startAngle + sweep * ratio
  const needlePos = polarToCartesian(cx, cy, r, activeEnd)

  const palette = TONE_MAP[tone]
  const look = dialLook(useTheme().theme)
  const gradientId = `arc-${title.replace(/\s+/g, '-')}`
  // Brass until the value is close to a limit.
  const brass = tone === 'amber' || tone === 'rose' ? palette.stroke : 'var(--ygg-accent, #d4af77)'
  const ticks = look === 'segments' ? 44 : 51
  const trackPath = describeArc(cx, cy, r, startAngle, endAngle)
  const activePath = ratio > 0.004 ? describeArc(cx, cy, r, startAngle, activeEnd) : ''

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden">
      <div className="flex items-start justify-between gap-2 mb-1 pr-9">
        <div>
          <h2 className="text-sm font-medium text-slate-300 tracking-wide uppercase">{title}</h2>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {badge}
      </div>

      <div className="relative flex flex-1 min-h-[208px] items-center justify-center my-1 [container-type:size]">
        <svg viewBox="0 0 280 216" className="w-[min(100cqw,130cqh,34rem)] h-auto overflow-visible" aria-label={title}>
          <defs>
            <filter id={`glow-${title.replace(/\s+/g, '-')}`} x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="0" stdDeviation="4.5" floodColor={palette.glow} />
            </filter>
          </defs>

          {/* Scale of the HUD and watchmaker looks */}
          {(look === 'segments' || look === 'classic') && Array.from({ length: ticks }, (_, i) => {
            const at = i / (ticks - 1)
            const major = look === 'classic' && i % 5 === 0
            const [from, to] = look === 'segments' ? [r - 9, r + 9] : [major ? r - 9 : r - 4, r + 5]
            const a = polarToCartesian(cx, cy, from, startAngle + sweep * at)
            const b = polarToCartesian(cx, cy, to, startAngle + sweep * at)
            const lit = value !== null && ratio > 0 && at <= ratio
            return (
              <line
                key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                strokeWidth={look === 'segments' ? 6 : major ? 2.6 : 1.3}
                style={{ stroke: lit ? (look === 'segments' ? palette.stroke : brass) : 'rgba(148, 163, 184, 0.2)', transition: 'stroke 300ms' }}
              />
            )
          })}
          {look === 'classic' && value !== null && (() => {
            const tip = polarToCartesian(cx, cy, r + 9, activeEnd)
            const left = polarToCartesian(cx, cy, r - 24, activeEnd - 3)
            const right = polarToCartesian(cx, cy, r - 24, activeEnd + 3)
            return <path d={`M${tip.x} ${tip.y}L${left.x} ${left.y}L${right.x} ${right.y}Z`} fill="#f6e3be" stroke="#0b0e15" strokeWidth="1" strokeLinejoin="round" />
          })()}

          {/* Bakgrunnsspor */}
          {(look === 'standard' || look === 'smooth') && <path
            d={trackPath}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth={look === 'smooth' ? 20 : 15}
            strokeLinecap="round"
          />}

          {/* Aktiv bue */}
          {look === 'smooth' && (
            <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={cx - r} y1="0" x2={cx + r} y2="0">
              <stop offset="0" style={{ stopColor: palette.stroke }} stopOpacity="0.3" />
              <stop offset="0.75" style={{ stopColor: palette.stroke }} />
            </linearGradient>
          )}
          {activePath && (look === 'standard' || look === 'smooth') && (
            <path
              d={activePath}
              fill="none"
              stroke={look === 'smooth' ? `url(#${gradientId})` : palette.stroke}
              strokeWidth={look === 'smooth' ? 20 : 15}
              strokeLinecap="round"
              filter={`url(#glow-${title.replace(/\s+/g, '-')})`}
              className="transition-all duration-500 ease-out"
            />
          )}

          {/* Grensemarkører */}
          {markers.map((m) => {
            const mRatio = Math.max(0, Math.min(1, (m.value - min) / (max - min)))
            const mAngle = startAngle + sweep * mRatio
            const inner = polarToCartesian(cx, cy, r - 12, mAngle)
            const outer = polarToCartesian(cx, cy, r + 12, mAngle)
            const labelPt = polarToCartesian(cx, cy, r + 24, mAngle)
            return (
              <g key={m.label}>
                <line
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke={m.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <text
                  x={labelPt.x}
                  y={labelPt.y + 3}
                  textAnchor="middle"
                  fill={m.color}
                  fontSize="10"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  {m.label}
                </text>
              </g>
            )
          })}

          {/* Aktivt punkt på enden */}
          {value !== null && (look === 'standard' || look === 'smooth') && (
            <circle
              cx={needlePos.x}
              cy={needlePos.y}
              r={look === 'smooth' ? 8 : 6}
              fill={look === 'smooth' ? '#fff' : '#0b1120'}
              stroke={look === 'smooth' ? 'rgba(255, 255, 255, 0.35)' : palette.stroke}
              strokeWidth="3.5"
              className="transition-all duration-500 ease-out"
            />
          )}

          {/* Min / Maks-etiketter */}
          <text x="58" y="209" textAnchor="middle" fill="#64748b" fontSize="11" className="tabular-nums">
            {min}
          </text>
          <text x="222" y="209" textAnchor="middle" fill="#64748b" fontSize="11" className="tabular-nums">
            {max.toLocaleString('nb-NO')}
          </text>
        </svg>

        {/* Senterverdi */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pt-5 pointer-events-none">
          <div className="flex items-baseline gap-1.5">
            <span className="text-4xl sm:text-[2.65rem] font-bold tracking-tight text-white tabular-nums">
              {displayValue}
            </span>
            <span className={`text-base font-semibold ${palette.text}`}>{unit}</span>
          </div>
        </div>
      </div>

      {footer && (
        <div className="pt-3 mt-1 border-t border-slate-800/80 text-xs text-slate-300">{footer}</div>
      )}
    </section>
  )
}
