import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { HAEntityState } from '../../types/ha'
import type { ForecastKind, ForecastPoint } from '../../utils/showcase'
import type { LoadSensorHistory } from '../SensorCard'

export type SubscribeForecast = (
  entityId: string, kind: ForecastKind, onForecast: (points: ForecastPoint[]) => void
) => () => void

/** What showcase cards need from the app, also when they are opened from a room card. */
export interface ShowcaseContext {
  states: Record<string, HAEntityState>
  nowMs: number
  serviceBusy: string | null
  loadHistory: LoadSensorHistory
  subscribeForecast: SubscribeForecast
  /** Address of a picture from Home Assistant, or null when it can't be reached from here. */
  assetUrl: (path: string) => string | null
  onCallService: (domain: string, service: string, data: Record<string, unknown>, entityId: string) => void
  /** One more line on the 24-hour ring. */
  extra?: ReactNode
}

export const Showcase = createContext<ShowcaseContext | null>(null)
export const useShowcase = () => useContext(Showcase)!

export interface ShowcaseCardProps {
  entityId: string
  title: string
}

interface ShellProps {
  /** Color of the light that the card gives off. */
  glow: string
  /** 0–1. */
  power: number
  backdrop?: ReactNode
  children: ReactNode
}

export function Shell({ glow, power, backdrop, children }: ShellProps) {
  return (
    <section
      className="showcase glass-card rounded-2xl relative isolate overflow-hidden flex-1 flex flex-col @container"
      style={{ '--glow': glow, '--power': Math.min(1, Math.max(0, power)) } as CSSProperties}
    >
      <div className="showcase-ambient" />
      {backdrop}
      <div className="relative flex-1 flex flex-col gap-4 p-4 sm:p-5">{children}</div>
    </section>
  )
}

/** Dial on top on phones, beside the controls where there is room. */
export function Split({ visual, children }: { visual: ReactNode; children: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col @lg:flex-row items-center gap-4 @lg:gap-8 @3xl:gap-14 @3xl:px-6">
      <div className="w-full @lg:w-[46%] @lg:max-w-72 shrink-0">{visual}</div>
      <div className="w-full min-w-0 flex-1 flex flex-col gap-3">{children}</div>
    </div>
  )
}

interface PillProps {
  icon?: LucideIcon
  label: string
  /** Read aloud instead of the label. */
  name?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

export function Pill({ icon: Icon, label, name, active, disabled, onClick }: PillProps) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex-1 min-w-fit min-h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-default ${
        active ? 'bg-white/16 border-white/30 text-white' : 'bg-slate-950/50 border-white/8 text-slate-300 hover:text-white hover:border-white/20'
      }`}
    >
      {Icon && <Icon className="w-4 h-4 shrink-0" />}
      {label}
    </button>
  )
}

const HOLD_MS = 900

/** Runs only after a steady press, for things that should not start by accident. */
export function HoldButton({ icon: Icon, label, hint, disabled, onHold }: {
  icon: LucideIcon
  label: string
  hint: string
  disabled?: boolean
  onHold: () => void
}) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const start = () => {
    if (holding) return
    setHolding(true)
    timer.current = setTimeout(() => { setHolding(false); onHold() }, HOLD_MS)
  }
  const stop = () => { clearTimeout(timer.current); setHolding(false) }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${label}. ${hint}`}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={event => { if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) start() }}
      onKeyUp={stop}
      onBlur={stop}
      className="relative overflow-hidden flex-1 min-h-14 rounded-xl border border-white/10 bg-slate-950/50 text-slate-100 text-sm font-semibold select-none cursor-pointer disabled:opacity-40 disabled:cursor-default"
      style={{ touchAction: 'manipulation' }}
    >
      <span
        className="absolute inset-0 origin-left bg-amber-400/35"
        style={{ transform: `scaleX(${holding ? 1 : 0})`, transition: `transform ${holding ? HOLD_MS : 180}ms linear` }}
      />
      <span className="relative flex flex-col items-center leading-tight">
        <span className="flex items-center gap-1.5"><Icon className="w-4 h-4" />{label}</span>
        <span className="text-[11px] font-normal text-slate-400">{hint}</span>
      </span>
    </button>
  )
}
