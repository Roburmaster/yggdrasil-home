import { dialLook, type DialLook } from '../../theme/themeConfig'
import { useTheme } from '../../theme/ThemeContext'
import { clockHands } from '../../utils/clockCard'

const C = 150
const ACCENT = 'var(--ygg-accent, #22d3ee)'
const ROMAN = ['XII', 'III', 'VI', 'IX']

const MARKS: Record<DialLook, { every: number; from: number; width: number; cap: 'round' | 'butt' }> = {
  standard: { every: 1, from: 132, width: 2, cap: 'round' },
  smooth: { every: 5, from: 138, width: 7, cap: 'round' },
  segments: { every: 1, from: 128, width: 7, cap: 'butt' },
  classic: { every: 1, from: 134, width: 1.3, cap: 'butt' },
}

/** A clock with hands. Each theme has its own face. */
export function ClockFace({ now, label }: { now: Date; label: string }) {
  const { theme } = useTheme()
  const style = dialLook(theme)
  const mark = MARKS[style]
  const hands = clockHands(now)
  const hand = (angle: number, length: number, width: number, color: string, tail = 0) => (
    <line
      x1={C} y1={C + tail} x2={C} y2={C - length} stroke={color} strokeWidth={width} strokeLinecap={style === 'segments' ? 'butt' : 'round'}
      transform={`rotate(${angle} ${C} ${C})`}
    />
  )
  const metal = style === 'classic' ? '#f0d7a7' : '#fff'

  return (
    <svg viewBox="0 0 300 300" role="img" aria-label={label} className="w-full h-full drop-shadow-[0_6px_24px_rgba(2,6,23,0.6)]">
      <circle cx={C} cy={C} r="146" fill="rgba(2,6,23,0.55)" stroke={style === 'classic' ? '#d4af77' : 'rgba(255,255,255,0.14)'} strokeWidth={style === 'classic' ? 2.5 : 1.5} />
      {Array.from({ length: 60 / mark.every }, (_, i) => {
        const minute = i * mark.every
        const major = minute % 5 === 0
        const lit = style === 'segments' && minute <= now.getSeconds()
        return (
          <line
            key={minute} x1={C} y1={C - mark.from + (major && style !== 'smooth' && style !== 'segments' ? 7 : 0)} x2={C} y2={C - 138.1}
            stroke={lit ? ACCENT : style === 'classic' ? '#d4af77' : '#fff'} opacity={lit ? 1 : major ? 0.85 : 0.28}
            strokeWidth={major && style !== 'smooth' && style !== 'segments' ? mark.width * 1.9 : mark.width} strokeLinecap={mark.cap}
            transform={`rotate(${minute * 6} ${C} ${C})`}
          />
        )
      })}
      {(style === 'classic' ? ROMAN : style === 'segments' ? [] : ['12', '3', '6', '9']).map((text, i) => {
        const angle = (i * Math.PI) / 2
        return (
          <text key={text} x={C + Math.sin(angle) * 106} y={C - Math.cos(angle) * 106 + 8} textAnchor="middle" fontSize="23" fontWeight="600"
            fill={metal} className="ygg-hero-num">{text}</text>
        )
      })}
      {hand(hands.hour, 66, 7.5, metal)}
      {hand(hands.minute, 100, 5, metal)}
      {hand(hands.second, 116, 2, ACCENT, 20)}
      <circle cx={C} cy={C} r="6.5" fill={ACCENT} />
      <circle cx={C} cy={C} r="2.5" fill="#020617" />
    </svg>
  )
}
