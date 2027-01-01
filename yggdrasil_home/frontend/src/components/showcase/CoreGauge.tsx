import { useTheme } from '../../theme/ThemeContext'
import { accentOf, dialLook } from '../../theme/themeConfig'
import { polar } from '../../utils/showcase'
import type { ArcGaugeProps } from '../ArcGauge'
import { Particles } from './Particles'
import { Shell } from './parts'
import { LOOKS } from './Ring'
import { ShaderCanvas } from './ShaderCanvas'

const CENTER = 150
const TONES = { emerald: '#10b981', amber: '#f59e0b', rose: '#f43f5e' }
const rgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

/** A meter with a living energy core that burns faster and brighter as the value rises. */
export default function CoreGauge({
  title, subtitle, value, displayValue, unit, min = 0, max, tone, markers = [], footer, badge,
}: ArcGaugeProps) {
  const { theme } = useTheme()
  const style = dialLook(theme)
  const look = LOOKS[style]
  const color = tone === 'cyan' ? accentOf(theme) : TONES[tone]
  const toRatio = (number: number) => (max > min ? Math.min(1, Math.max(0, (number - min) / (max - min))) : 0)
  const ratio = value === null ? 0 : toRatio(value)
  const part = (share: number, lift: number) => rgb(color).map(channel => channel * share + lift) as [number, number, number]

  return (
    <Shell
      glow={color}
      power={value === null ? 0 : 0.35 + ratio * 0.65}
      backdrop={tone === 'rose' && <Particles kind="embers" strength={0.9} className="absolute inset-0 w-full h-full pointer-events-none" />}
    >
      <div className="flex items-start justify-between gap-2 pr-9">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-slate-300 tracking-wide uppercase truncate">{title}</h2>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5 truncate">{subtitle}</p>}
        </div>
        {badge}
      </div>
      <div className="flex-1 min-h-[min(20rem,calc(100cqw-2.5rem))] flex items-center justify-center [container-type:size]">
      <div
        role="meter" aria-label={title} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value ?? undefined}
        aria-valuetext={value === null ? '—' : `${displayValue} ${unit}`}
        className="relative w-[min(100cqw,100cqh,36rem)] aspect-square"
      >
        <div className="absolute inset-[18%] rounded-full" style={{ background: `radial-gradient(circle, color-mix(in srgb, ${color} 30%, #020617), #020617 68%, transparent 72%)` }} />
        <ShaderCanvas
          shader="orb" scale={1} spin={0.2 + ratio * 2}
          className={`absolute inset-[12%] w-[76%] h-[76%] transition-opacity duration-500 ${value === null ? 'opacity-20' : ''}`}
          input={{ a: [0.15 + ratio * 0.85, 0, 0, 0], b: [0, 0, 0, 0], low: part(0.42, 0), high: part(0.75, 0.22) }}
        />
        <svg viewBox="0 0 300 300" aria-hidden="true" className="absolute inset-0 w-full h-full overflow-visible">
          {Array.from({ length: look.ticks }, (_, i) => {
            const at = i / (look.ticks - 1)
            const major = i % 10 === 0
            const [x1, y1] = polar(CENTER, major ? look.majorFrom : look.from, at)
            const [x2, y2] = polar(CENTER, style === 'smooth' ? 131.1 : 140, at)
            return (
              <line
                key={i} x1={x1} y1={y1} x2={x2} y2={y2}
                strokeWidth={major ? look.majorWidth : look.width} strokeLinecap={look.cap}
                style={{
                  stroke: value !== null && ratio > 0 && at <= ratio ? `color-mix(in srgb, ${color} ${Math.round(55 + at * 45)}%, white)` : style === 'smooth' ? '#252a33' : 'rgba(148,163,184,0.2)',
                  transition: 'stroke 300ms',
                }}
              />
            )
          })}
          {markers.map(marker => {
            const at = toRatio(marker.value)
            const [x1, y1] = polar(CENTER, 117, at)
            const [x2, y2] = polar(CENTER, 146, at)
            const [x, y] = polar(CENTER, 160, at)
            return (
              <g key={marker.label}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={marker.color} strokeWidth="3.5" strokeLinecap="round" />
                <text x={x} y={y + 4} textAnchor="middle" fill={marker.color} fontSize="12" fontWeight="700" className="tabular-nums">{marker.label}</text>
              </g>
            )
          })}
          <text x="62" y="268" textAnchor="middle" fill="#94a3b8" fontSize="12" className="tabular-nums">{min}</text>
          <text x="238" y="268" textAnchor="middle" fill="#94a3b8" fontSize="12" className="tabular-nums">{max.toLocaleString('nb-NO')}</text>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none [text-shadow:0_1px_10px_rgba(2,6,23,0.95),0_0_3px_rgba(2,6,23,0.8)]">
          <span className="text-4xl font-bold text-white tabular-nums tracking-tight leading-none">{displayValue}</span>
          <span className="text-sm font-semibold text-white mt-1">{unit}</span>
        </div>
      </div>
      </div>
      {footer && <div className="pt-3 border-t border-white/10 text-xs text-slate-300">{footer}</div>}
    </Shell>
  )
}
