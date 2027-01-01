import type { ReactNode } from 'react'
import type { GaugeMarker } from './ArcGauge'
import { Zap } from 'lucide-react'
import { formatNumberNb } from '../utils/format'
import { useTheme } from '../theme/ThemeContext'
import type { ThemeMeterStyle } from '../theme/themeConfig'

export type ThrottleTone = 'emerald' | 'cyan' | 'amber' | 'rose'

export interface ThrottleStatusPill {
  label: string
  tone: ThrottleTone | 'slate'
}

export interface PowerThrottleCardProps {
  title: string
  subtitle?: string
  value: number | null
  displayValue: string
  unit: string
  min?: number
  max: number
  threshold?: number
  thresholdLabel?: string
  /** More levels to mark on the bar. Those with a name are explained below the scale. */
  markers?: GaugeMarker[]
  peakValue?: number | null
  peakLabel?: string
  statusPill?: ThrottleStatusPill
  footer?: ReactNode
  tone?: ThrottleTone
  locale?: string
  meterStyle?: ThemeMeterStyle
}

export interface ThrottleTick {
  value: number
  pct: number
  label: string
  isThreshold?: boolean
}

const SEGMENTS = 48

const TONE_STYLES: Record<ThrottleTone, {
  iconBg: string
  iconBorder: string
  iconColor: string
  cursorGlow: string
  ambientGlow: string
  unitText: string
}> = {
  emerald: {
    iconBg: 'bg-emerald-500/12',
    iconBorder: 'border-emerald-500/30',
    iconColor: 'text-emerald-400',
    cursorGlow: '0 0 12px 2px rgba(16, 185, 129, 0.85), 0 0 24px 4px rgba(16, 185, 129, 0.4)',
    ambientGlow: 'rgba(16, 185, 129, 0.14)',
    unitText: 'text-emerald-300',
  },
  cyan: {
    iconBg: 'bg-cyan-500/12',
    iconBorder: 'border-cyan-500/30',
    iconColor: 'text-cyan-400',
    cursorGlow: '0 0 12px 2px rgba(34, 211, 238, 0.9), 0 0 24px 4px rgba(34, 211, 238, 0.42)',
    ambientGlow: 'rgba(34, 211, 238, 0.14)',
    unitText: 'text-cyan-300',
  },
  amber: {
    iconBg: 'bg-amber-500/14',
    iconBorder: 'border-amber-500/35',
    iconColor: 'text-amber-400',
    cursorGlow: '0 0 12px 2px rgba(245, 158, 11, 0.9), 0 0 24px 4px rgba(245, 158, 11, 0.45)',
    ambientGlow: 'rgba(245, 158, 11, 0.16)',
    unitText: 'text-amber-300',
  },
  rose: {
    iconBg: 'bg-rose-500/16',
    iconBorder: 'border-rose-500/40',
    iconColor: 'text-rose-400',
    cursorGlow: '0 0 14px 2px rgba(244, 63, 94, 0.95), 0 0 28px 6px rgba(244, 63, 94, 0.5)',
    ambientGlow: 'rgba(244, 63, 94, 0.22)',
    unitText: 'text-rose-300',
  },
}

const PILL_STYLES: Record<ThrottleTone | 'slate', { container: string; dot: string }> = {
  emerald: {
    container: 'bg-emerald-950/65 border-emerald-500/35 text-emerald-200',
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]',
  },
  cyan: {
    container: 'bg-slate-900/85 border-cyan-500/30 text-slate-100',
    dot: 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]',
  },
  amber: {
    container: 'bg-amber-950/60 border-amber-500/35 text-amber-200',
    dot: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]',
  },
  rose: {
    container: 'bg-rose-950/75 border-rose-500/45 text-rose-200',
    dot: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.95)]',
  },
  slate: {
    container: 'bg-slate-900/80 border-slate-700/80 text-slate-200',
    dot: 'bg-slate-400',
  },
}

/**
 * Computes a clean, linear upper bound so high live readings never clip off-scale.
 */
export function computeEffectiveMax(
  baseMax: number,
  unit: string,
  value: number | null,
  peakValue?: number | null,
  threshold?: number
): number {
  const safeBase = Number.isFinite(baseMax) && baseMax > 0 ? baseMax : 100
  // The chosen range stays until something is outside it. Room to spare is only added above it.
  if (![value, peakValue].some((v) => v != null && v > safeBase) && !(threshold !== undefined && threshold >= safeBase)) return safeBase

  const highest = Math.max(
    safeBase,
    value !== null && Number.isFinite(value) ? value * 1.08 : 0,
    peakValue !== null && peakValue !== undefined && Number.isFinite(peakValue) ? peakValue * 1.04 : 0,
    threshold !== undefined && Number.isFinite(threshold) ? threshold * 1.15 : 0
  )
  if (unit === 'W') {
    const wattSteps = [1000, 2000, 3000, 4000, 6000, 8000, 10000, 12000, 15000, 20000, 25000]
    const match = wattSteps.find((s) => s >= highest)
    return match ?? Math.ceil(highest / 5000) * 5000
  }

  const magnitude = Math.pow(10, Math.floor(Math.log10(highest)))
  const step = magnitude / 2
  return Math.ceil(highest / step) * step
}

/**
 * Returns the LED segment color along the emerald -> cyan -> amber -> orange -> rose throttle curve.
 */
export function getSegmentColor(segRatio: number, thresholdRatio: number | null): string {
  const limit = thresholdRatio !== null && thresholdRatio > 0.15 && thresholdRatio < 0.98
    ? thresholdRatio
    : 0.85

  if (segRatio > limit) return '#f43f5e' // Rose / redline
  const p = segRatio / limit
  if (p < 0.34) return '#10b981' // Emerald
  if (p < 0.48) return '#14b8a6' // Teal bridge
  if (p < 0.68) return '#22d3ee' // Cyan
  if (p < 0.86) return '#f59e0b' // Amber
  return '#f97316' // Vivid orange approaching limit
}

/**
 * Builds mathematically linear ticks along [min, effectiveMax], inserting the threshold tick cleanly.
 */
export function buildThrottleTicks(
  min: number,
  effectiveMax: number,
  unit: string,
  locale: string,
  threshold?: number,
  thresholdLabel?: string
): ThrottleTick[] {
  const span = Math.max(1e-6, effectiveMax - min)
  const useKwLabels = unit === 'W' && effectiveMax >= 2000

  const formatTick = (v: number): string => {
    if (v === 0) return '0'
    if (useKwLabels) {
      const kw = v / 1000
      const decimals = Number.isInteger(kw) ? 0 : 1
      return `${formatNumberNb(kw, decimals, locale)} kW`
    }
    const decimals = Number.isInteger(v) ? 0 : 1
    return unit ? `${formatNumberNb(v, decimals, locale)} ${unit}` : formatNumberNb(v, decimals, locale)
  }

  let step: number
  if (useKwLabels) {
    step = effectiveMax <= 4000 ? 1000 : effectiveMax <= 10000 ? 2000 : effectiveMax <= 16000 ? 4000 : 5000
  } else {
    step = span / 4
  }

  const ticks: ThrottleTick[] = []
  for (let v = min; v <= effectiveMax + step * 0.01; v += step) {
    const clampedV = Math.min(effectiveMax, v)
    const pct = ((clampedV - min) / span) * 100
    ticks.push({ value: clampedV, pct, label: formatTick(clampedV) })
    if (clampedV >= effectiveMax) break
  }

  if (threshold !== undefined && threshold > min && threshold < effectiveMax) {
    const tPct = ((threshold - min) / span) * 100
    const filtered = ticks.filter((tk) => tk.pct === 0 || tk.pct === 100 || Math.abs(tk.pct - tPct) >= 6.5)
    filtered.push({
      value: threshold,
      pct: tPct,
      label: thresholdLabel || formatTick(threshold),
      isThreshold: true,
    })
    filtered.sort((a, b) => a.pct - b.pct)
    return filtered
  }

  return ticks
}

export function PowerThrottleCard({
  title,
  subtitle,
  value,
  displayValue,
  unit,
  min = 0,
  max,
  threshold,
  thresholdLabel,
  markers = [],
  peakValue = null,
  peakLabel,
  statusPill,
  footer,
  tone,
  locale = 'nb-NO',
  meterStyle,
}: PowerThrottleCardProps) {
  const { theme } = useTheme()
  const activeMeterStyle: ThemeMeterStyle = meterStyle ?? theme.meterStyle
  const isSciFi = theme.surface === 'scifi'
  const effectiveMax = computeEffectiveMax(max, unit, value, peakValue, threshold)
  const span = Math.max(1e-6, effectiveMax - min)
  const clamped = value === null ? min : Math.max(min, Math.min(effectiveMax, value))
  const fillRatio = value === null ? 0 : (clamped - min) / span
  const fillPct = fillRatio * 100

  const hasThreshold = threshold !== undefined && threshold > min && threshold < effectiveMax
  const thresholdRatio = hasThreshold ? (threshold - min) / span : null
  const thresholdPct = thresholdRatio !== null ? thresholdRatio * 100 : null
  const isOverThreshold = value !== null && hasThreshold && value >= threshold

  const resolvedTone: ThrottleTone =
    tone ??
    (value === null
      ? 'cyan'
      : isOverThreshold
        ? 'rose'
        : hasThreshold && value >= threshold * 0.78
          ? 'amber'
          : fillRatio >= 0.85
            ? 'rose'
            : fillRatio >= 0.65
              ? 'amber'
              : fillRatio < 0.25
                ? 'emerald'
                : 'cyan')

  const palette = TONE_STYLES[resolvedTone]
  const ticks = buildThrottleTicks(min, effectiveMax, unit, locale, threshold, thresholdLabel)

  const showPeak =
    peakValue !== null &&
    value !== null &&
    Number.isFinite(peakValue) &&
    peakValue > value + span * 0.015 &&
    peakValue <= effectiveMax
  const peakPct = showPeak ? ((Math.max(min, Math.min(effectiveMax, peakValue)) - min) / span) * 100 : null

  const levels = markers
    .filter((marker) => marker.value > min && marker.value < effectiveMax)
    .sort((a, b) => a.value - b.value)
    .map((marker) => ({ ...marker, pct: ((marker.value - min) / span) * 100 }))
  // The threshold has its own line and label, so it is only explained here.
  const extra = levels.filter((marker) => marker.value !== threshold)
  const levelLines = extra.map((marker) => (
    <div
      key={marker.value}
      aria-hidden="true"
      data-level={marker.value}
      className="pointer-events-none absolute -top-1.5 -bottom-1.5 w-[2px] -translate-x-1/2 rounded-full z-10"
      style={{ left: `${marker.pct}%`, background: marker.color, boxShadow: `0 0 8px ${marker.color}aa` }}
    />
  ))

  const pillTone = statusPill?.tone ?? resolvedTone
  const pillStyle = PILL_STYLES[pillTone]
  const activeColor = value !== null ? getSegmentColor(fillRatio, thresholdRatio) : '#22d3ee'

  return (
    <section
      className={`glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden transition-colors duration-300 ${
        isOverThreshold ? 'ring-1 ring-rose-500/35' : ''
      }`}
    >
      {/* Subtil bakgrunnsglød ved høy/overlast */}
      {value !== null && fillRatio > 0.02 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-28 blur-2xl opacity-65 transition-opacity duration-500"
          style={{
            background: isOverThreshold
              ? `radial-gradient(ellipse 46% 60% at ${Math.min(92, Math.max(55, fillPct))}% 50%, ${palette.ambientGlow}, transparent 75%)`
              : `radial-gradient(ellipse 42% 55% at ${Math.min(85, Math.max(15, fillPct))}% 50%, ${palette.ambientGlow}, transparent 75%)`,
          }}
        />
      )}

      {/* Topptekst: Ikon + Tittel til venstre, stor verdi + status-pill til høyre */}
      <div className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pr-10">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors duration-300 ${palette.iconBg} ${palette.iconBorder}`}
          >
            <Zap className={`w-4 h-4 ${palette.iconColor}`} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold text-slate-200 tracking-wider uppercase truncate">
              {title}
            </h2>
            {subtitle && <p className="text-[11px] sm:text-xs text-slate-400 truncate mt-0.5">{subtitle}</p>}
          </div>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 ml-auto">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="ygg-hero-num text-2xl sm:text-[2rem] font-bold tracking-tight text-white leading-none">
              {displayValue}
            </span>
            {unit && <span className={`text-sm sm:text-base font-semibold ${palette.unitText}`}>{unit}</span>}
          </div>

          {statusPill && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap ${pillStyle.container}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pillStyle.dot}`} />
              <span>{statusPill.label}</span>
            </span>
          )}
        </div>
      </div>

      {/* Horisontal segmentert LED-throttle */}
      <div className={`relative mb-2 ${thresholdPct !== null || extra.length > 0 ? 'mt-7' : 'mt-5'}`}>
        {/* Flytende terskel-tag over baren */}
        {thresholdPct !== null && (
          <div
            className="pointer-events-none absolute -top-6 -translate-x-1/2 z-20"
            style={{ left: `${thresholdPct}%` }}
          >
            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums bg-rose-950/90 border border-rose-500/45 text-rose-200 shadow-sm whitespace-nowrap">
              {thresholdLabel || `${formatNumberNb(threshold! / 1000, Number.isInteger(threshold! / 1000) ? 0 : 1, locale)} kW`}
            </span>
          </div>
        )}

        {extra.map((marker, i) => {
          // A label with another level close to its right moves to the left of its line.
          const next = Math.min(extra[i + 1]?.pct ?? Infinity, thresholdPct !== null && thresholdPct > marker.pct ? thresholdPct : Infinity)
          return (
            <span
              key={marker.value}
              className="pointer-events-none absolute -top-5 z-20 text-[10px] font-bold tabular-nums whitespace-nowrap"
              style={{ left: `${marker.pct}%`, color: marker.color, transform: next - marker.pct < 9 ? 'translateX(calc(-100% - 3px))' : 'translateX(-50%)' }}
            >
              {marker.label}
            </span>
          )
        })}

        {/* Innfelt throttle-spor (tilpasser seg aktivt tema: Segmentert LED / Smooth Modern / Classic Luxury) */}
        {activeMeterStyle === 'smooth' ? (
          <div
            role="meter"
            aria-label={title}
            aria-valuemin={min}
            aria-valuemax={effectiveMax}
            aria-valuenow={value ?? undefined}
            aria-valuetext={value !== null ? `${displayValue} ${unit}`.trim() : '—'}
            data-meter-style="smooth"
            className="relative h-5 sm:h-6 rounded-full bg-slate-900/90 border border-white/10 p-0.5 shadow-[inset_0_2px_8px_rgba(0,0,0,0.55)]"
          >
            <div className="relative w-full h-full rounded-full overflow-hidden">
              <div
                className="absolute inset-0 opacity-22"
                style={{
                  background:
                    'linear-gradient(90deg, #10b981 0%, #38bdf8 34%, #f5b971 62%, #f97316 80%, #f43f5e 100%)',
                }}
              />
              {value !== null && (
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{
                    width: `${Math.max(1.5, Math.min(100, fillPct))}%`,
                    background:
                      'linear-gradient(90deg, #10b981 0%, #38bdf8 40%, #f5b971 72%, #f97316 88%, #f43f5e 100%)',
                    boxShadow: `0 0 18px ${activeColor}66`,
                  }}
                />
              )}
            </div>

            {levelLines}
            {peakPct !== null && (
              <div
                title={peakLabel}
                aria-label={peakLabel}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border-2 border-white/80 bg-slate-950/90 z-10 transition-all duration-500"
                style={{ left: `${peakPct}%` }}
              />
            )}

            {thresholdPct !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-1.5 -bottom-1.5 w-[2px] -translate-x-1/2 bg-amber-200/80 rounded-full z-10 shadow-[0_0_8px_rgba(251,191,36,0.75)]"
                style={{ left: `${thresholdPct}%` }}
              />
            )}

            {value !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 border-white/90 bg-white/25 backdrop-blur-md z-20 transition-all duration-500 ease-out"
                style={{
                  left: `${Math.max(2, Math.min(98, fillPct))}%`,
                  boxShadow: `0 0 18px ${activeColor}aa, inset 0 1px 4px rgba(255,255,255,0.6)`,
                }}
              />
            )}
          </div>
        ) : activeMeterStyle === 'classic' ? (
          <div
            role="meter"
            aria-label={title}
            aria-valuemin={min}
            aria-valuemax={effectiveMax}
            aria-valuenow={value ?? undefined}
            aria-valuetext={value !== null ? `${displayValue} ${unit}`.trim() : '—'}
            data-meter-style="classic"
            className="relative rounded-full bg-[#0a0d14] border border-[#d4af77]/35 px-1.5 py-1.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]"
          >
            <div className="relative h-3.5 sm:h-4 rounded-full bg-[#151923] overflow-hidden">
              {thresholdPct !== null && (
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 right-0 bg-[#9f2d42]/28"
                  style={{ left: `${thresholdPct}%` }}
                />
              )}
              {value !== null && (
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{
                    width: `${Math.max(1.5, Math.min(100, fillPct))}%`,
                    background: isOverThreshold
                      ? 'linear-gradient(90deg, #a6824d 0%, #d4af77 45%, #c77b3d 75%, #b9384d 100%)'
                      : 'linear-gradient(90deg, #9b7642 0%, #d4af77 65%, #f0d7a7 100%)',
                    boxShadow: 'inset 0 1px 0 rgba(255,248,230,0.45)',
                  }}
                />
              )}
            </div>

            {levelLines}
            {peakPct !== null && (
              <div
                title={peakLabel}
                aria-label={peakLabel}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-[#f6f1e7] border border-[#b8935c] z-10 transition-all duration-500"
                style={{ left: `${peakPct}%` }}
              />
            )}

            {thresholdPct !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-1.5 -bottom-1.5 w-[1.5px] -translate-x-1/2 bg-rose-400/90 z-10"
                style={{ left: `${thresholdPct}%` }}
              />
            )}

            {value !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-6 sm:h-7 rounded-full border border-[#f6e3be]/80 bg-gradient-to-b from-[#f0d5a4] via-[#d4af77] to-[#8d6938] z-20 transition-all duration-500 ease-out shadow-[0_2px_10px_rgba(212,175,119,0.55)]"
                style={{ left: `${Math.max(1.5, Math.min(98.5, fillPct))}%` }}
              />
            )}
          </div>
        ) : (
        <div
          role="meter"
          aria-label={title}
          aria-valuemin={min}
          aria-valuemax={effectiveMax}
          aria-valuenow={value ?? undefined}
          aria-valuetext={value !== null ? `${displayValue} ${unit}`.trim() : '—'}
          data-meter-style="segmented"
          className={`relative bg-[#090f1b]/95 border px-2 sm:px-2.5 py-2 sm:py-2.5 shadow-[inset_0_2px_8px_rgba(0,0,0,0.65)] ${
            isSciFi ? 'rounded-md border-cyan-500/35' : 'rounded-xl border-slate-700/45'
          }`}
        >
          <div className="relative h-7 sm:h-9 flex items-center gap-[2px] sm:gap-[3.5px]">
            {Array.from({ length: SEGMENTS }, (_, idx) => {
              const segRatio = (idx + 0.5) / SEGMENTS
              const isLit = value !== null && (segRatio <= fillRatio || (idx === 0 && fillRatio > 0.004))
              const inRedline = thresholdRatio !== null && segRatio > thresholdRatio
              const color = getSegmentColor(segRatio, thresholdRatio)
              const nearTip = isLit && Math.abs(fillRatio - segRatio) < 0.06

              return (
                <span
                  key={idx}
                  className={`flex-1 h-full transition-all duration-300 ${isSciFi ? 'rounded-[1px]' : 'rounded-[3px]'}`}
                  style={{
                    backgroundColor: isLit
                      ? color
                      : inRedline
                        ? 'rgba(244, 63, 94, 0.22)'
                        : 'rgba(148, 163, 184, 0.14)',
                    boxShadow: isLit
                      ? nearTip
                        ? `0 0 10px ${color}b8, inset 0 1px 0 rgba(255,255,255,0.45)`
                        : `0 0 6px ${color}66, inset 0 1px 0 rgba(255,255,255,0.28)`
                      : 'inset 0 1px 0 rgba(255,255,255,0.03)',
                    opacity: isLit ? 1 : inRedline ? 0.85 : 0.72,
                  }}
                />
              )
            })}

            {/* Spøkelsesmarkør for nylig toppforbruk (peak hold) */}
            {levelLines}
            {peakPct !== null && (
              <div
                title={peakLabel}
                aria-label={peakLabel}
                className="absolute -top-1.5 -bottom-1.5 w-[1.5px] bg-slate-300/65 rounded-full z-10 transition-all duration-500"
                style={{ left: `${peakPct}%` }}
              />
            )}

            {/* Rød kapasitetsgrense-linje */}
            {thresholdPct !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-2 -bottom-2 w-[2px] -translate-x-1/2 bg-rose-500/90 rounded-full z-10 shadow-[0_0_8px_rgba(244,63,94,0.75)]"
                style={{ left: `${thresholdPct}%` }}
              />
            )}

            {/* Lysende aktiv throttle-markør */}
            {value !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-1.5 -bottom-1.5 w-[3.5px] -translate-x-1/2 rounded-full bg-white z-20 transition-all duration-500 ease-out"
                style={{
                  left: `${Math.max(0.5, Math.min(99.5, fillPct))}%`,
                  boxShadow: `0 0 10px 2px ${activeColor}cc, ${palette.cursorGlow}`,
                }}
              />
            )}
          </div>
        </div>
        )}

        {/* Presisjonsskala under sporet */}
        <div className="relative mt-2 px-2 sm:px-2.5 select-none">
          {/* Fine delestreker */}
          <div className="flex items-center justify-between h-1.5 opacity-55" aria-hidden="true">
            {Array.from({ length: 41 }, (_, i) => {
              const major = i % 5 === 0
              return (
                <span
                  key={i}
                  className={major ? 'w-px h-1.5 bg-slate-400/80' : 'w-px h-1 bg-slate-600/70'}
                />
              )
            })}
          </div>

          {/* Lineært plasserte skala-etiketter */}
          <div className="relative h-4 mt-1">
            {ticks.map((tick) => {
              const alignClass =
                tick.pct <= 2
                  ? 'translate-x-0 text-left'
                  : tick.pct >= 98
                    ? '-translate-x-full text-right'
                    : '-translate-x-1/2 text-center'
              return (
                <span
                  key={`${tick.value}-${tick.isThreshold ? 't' : 'm'}`}
                  className={`absolute top-0 text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap ${alignClass} ${
                    tick.isThreshold ? 'font-semibold text-rose-400' : 'text-slate-400'
                  }`}
                  style={{ left: `${tick.pct}%` }}
                >
                  {tick.label}
                </span>
              )
            })}
          </div>
        </div>
      </div>

      {levels.some((marker) => marker.name) && (
        <ul className="relative flex flex-wrap gap-x-4 gap-y-1 mb-2 text-[11px] text-slate-300 tabular-nums">
          {levels.filter((marker) => marker.name).map((marker) => (
            <li key={marker.value} className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: marker.color }} />
              {marker.name} <strong className="font-semibold">{marker.label}</strong>
            </li>
          ))}
        </ul>
      )}

      {footer && (
        <div className="relative pt-3 mt-1 border-t border-slate-800/80 text-xs text-slate-300">
          {footer}
        </div>
      )}
    </section>
  )
}
