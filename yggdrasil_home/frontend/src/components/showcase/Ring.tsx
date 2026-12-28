import { useId, useRef, type ReactNode } from 'react'
import type { DraftValue } from '../../hooks/useDraftValue'
import { angleRatio, polar } from '../../utils/showcase'

const TICKS = 81
const CENTER = 150

interface RingProps {
  label: string
  control: DraftValue
  min: number
  max: number
  step: number
  disabled: boolean
  /** Color of the ring at a position 0–1. */
  color: (ratio: number) => string
  format: (value: number) => string
  /** A second value on the same scale, such as the measured temperature. */
  marker?: number | null
  /** Let the ticks between marker and value pulse: the device is working towards the value. */
  working?: boolean
  /** Show the ring unlit, for devices that are off. */
  dim?: boolean
  children: ReactNode
}

/** Instrument dial. Drag anywhere on the ring, or use the arrow keys. */
export function Ring({
  label, control, min, max, step, disabled, color, format, marker = null, working, dim, children,
}: RingProps) {
  const svg = useRef<SVGSVGElement>(null)
  const dragging = useRef(false)
  const glow = useId()
  const { shown } = control
  const toRatio = (value: number) => Math.min(1, Math.max(0, (value - min) / (max - min)))
  const ratio = shown === null ? null : toRatio(shown)
  const mark = marker === null ? null : toRatio(marker)
  const choose = (value: number) => {
    const snapped = Number((min + Math.round((value - min) / step) * step).toFixed(3))
    const next = Math.min(max, Math.max(min, snapped))
    if (next !== shown) control.change(next)
  }
  const follow = (event: React.PointerEvent) => {
    const box = svg.current!.getBoundingClientRect()
    const next = angleRatio(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2)
    // Crossing the opening at the bottom must not jump from one end to the other.
    if (dragging.current && ratio !== null && Math.abs(next - ratio) > 0.5) return
    choose(min + next * (max - min))
  }
  const keys: Record<string, number> = {
    ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 10, PageDown: -step * 10,
  }
  const knob = ratio === null ? null : polar(CENTER, 131, ratio)

  return (
    <div className="relative w-full max-w-72 aspect-square mx-auto shrink-0">
      <svg ref={svg} viewBox="0 0 300 300" className="absolute inset-0 w-full h-full overflow-visible">
        <defs>
          <filter id={glow} x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="6" /></filter>
        </defs>
        {Array.from({ length: TICKS }, (_, i) => {
          const at = i / (TICKS - 1)
          const lit = ratio !== null && !dim && at <= ratio + 0.001
          const between = working && ratio !== null && mark !== null && at > Math.min(ratio, mark) && at < Math.max(ratio, mark)
          const [x1, y1] = polar(CENTER, i % 10 ? 124 : 120, at)
          const [x2, y2] = polar(CENTER, 140, at)
          return (
            <line
              key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={3.2} strokeLinecap="round"
              stroke={lit || between ? color(at) : 'rgba(148,163,184,0.2)'}
              className={between ? 'showcase-pulse' : undefined}
              style={between ? { animationDelay: `${(at - Math.min(ratio!, mark!)) * 3}s` } : { transition: 'stroke 200ms' }}
            />
          )
        })}
        {mark !== null && (() => {
          const [x, y] = polar(CENTER, 109, mark)
          return <circle cx={x} cy={y} r="4.5" fill="#e2e8f0" stroke="#0e1422" strokeWidth="2" />
        })()}
        {knob && (
          <g>
            {!dim && <circle cx={knob[0]} cy={knob[1]} r="13" fill={color(ratio!)} opacity="0.75" filter={`url(#${glow})`} />}
            <circle cx={knob[0]} cy={knob[1]} r="12" fill={dim ? '#94a3b8' : '#fff'} stroke="#0b1120" strokeWidth="3" />
          </g>
        )}
        <path
          d={(() => {
            const [x1, y1] = polar(CENTER, 131, 0)
            const [x2, y2] = polar(CENTER, 131, 1)
            return `M${x1} ${y1}A131 131 0 1 1 ${x2} ${y2}`
          })()}
          fill="none" stroke="transparent" strokeWidth="40" strokeLinecap="round" pointerEvents={disabled ? 'none' : 'stroke'}
          role="slider" tabIndex={disabled ? -1 : 0}
          aria-label={label} aria-disabled={disabled} aria-valuemin={min} aria-valuemax={max}
          aria-valuenow={shown ?? undefined} aria-valuetext={shown === null ? '—' : format(shown)}
          className="cursor-grab active:cursor-grabbing outline-none focus-visible:stroke-cyan-400/25"
          style={{ touchAction: 'none' }}
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId)
            follow(event)
            dragging.current = true
          }}
          onPointerMove={event => { if (dragging.current) follow(event) }}
          onPointerUp={() => { dragging.current = false; control.flush() }}
          onPointerCancel={() => { dragging.current = false; control.cancel() }}
          onKeyDown={event => {
            if (disabled || !(event.key in keys)) return
            event.preventDefault()
            choose((shown ?? min) + keys[event.key])
          }}
        />
      </svg>
      <div className="absolute inset-[18%] rounded-full flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}
