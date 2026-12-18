import type { ReactNode } from 'react'

export interface GaugeMarker {
  value: number
  label: string
  color: string
}

interface ArcGaugeProps {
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
    stroke: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.35)',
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

      <div className="relative flex items-center justify-center my-1">
        <svg viewBox="0 0 280 216" className="w-full max-w-[270px] h-auto overflow-visible" aria-label={title}>
          <defs>
            <filter id={`glow-${title.replace(/\s+/g, '-')}`} x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="0" stdDeviation="4.5" floodColor={palette.glow} />
            </filter>
          </defs>

          {/* Bakgrunnsspor */}
          <path
            d={trackPath}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="15"
            strokeLinecap="round"
          />

          {/* Aktiv bue */}
          {activePath && (
            <path
              d={activePath}
              fill="none"
              stroke={palette.stroke}
              strokeWidth="15"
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
          {value !== null && (
            <circle
              cx={needlePos.x}
              cy={needlePos.y}
              r="6"
              fill="#0b1120"
              stroke={palette.stroke}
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
