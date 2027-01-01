import { usePowerGoals } from '../config/powerLimit'
import { useMemo, useState } from 'react'
import {
  Activity,
  Flame,
  Layers,
  Power,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react'
import type { EntityBindings } from '../config/haEntities'
import { useLanguage } from '../i18n/LanguageContext'
import { useCardTitle } from './CardTitle'
import type { HAEntityState } from '../types/ha'
import { buildPowerBreakdown } from '../utils/consumers'
import { formatNumberNb } from '../utils/format'
import { canControl } from '../services/serverSync'

interface PowerConsumersViewProps {
  states: Record<string, HAEntityState>
  bindings: EntityBindings
  hourlyEnergyKwh: number | null
  hourlyForecastKwh: number | null
  now: Date
  serviceBusy: string | null
  onCallService: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId: string
  ) => void
}

interface DonutSlice {
  id: string
  label: string
  watts: number
  pct: number
  color: string
  isUnmeasured?: boolean
}

export function PowerConsumersView({
  states,
  bindings,
  hourlyEnergyKwh,
  hourlyForecastKwh,
  now,
  serviceBusy,
  onCallService,
}: PowerConsumersViewProps) {
  const { t, locale } = useLanguage()
  const cardTitle = useCardTitle(t.liveFlowTitle)
  const goals = usePowerGoals()
  const [selectedSliceId, setSelectedSliceId] = useState<string | null>(null)
  const [simulatedOffIds, setSimulatedOffIds] = useState<Set<string>>(() => new Set())

  const breakdown = useMemo(() => buildPowerBreakdown(states, bindings), [states, bindings])

  const slices = useMemo<DonutSlice[]>(() => {
    const list: DonutSlice[] = breakdown.consumers
      .filter((c) => c.watts > 0)
      .map((c) => ({
        id: c.entityId,
        label: c.name,
        watts: c.watts,
        pct: c.sharePct,
        color: c.color,
      }))

    if (breakdown.unmeasuredW > 0) {
      const denom = Math.max(breakdown.totalMeterW ?? 0, breakdown.measuredSumW)
      list.push({
        id: '__unmeasured__',
        label: t.unmeasuredLoad,
        watts: breakdown.unmeasuredW,
        pct: denom > 0 ? (breakdown.unmeasuredW / denom) * 100 : 0,
        color: '#334155',
        isUnmeasured: true,
      })
    }
    return list
  }, [breakdown, t.unmeasuredLoad])

  // SVG Donut geometri
  const radius = 84
  const circumference = 2 * Math.PI * radius
  const donutSegments = useMemo(() => {
    let offset = 0
    return slices.map((slice) => {
      const fraction = Math.max(0, Math.min(1, slice.pct / 100))
      const segLen = Math.max(0, fraction * circumference - (slices.length > 1 ? 3 : 0))
      const currentOffset = offset
      offset += fraction * circumference
      return {
        ...slice,
        dashArray: `${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}`,
        dashOffset: -currentOffset,
      }
    })
  }, [slices, circumference])

  const selectedSlice = slices.find((s) => s.id === selectedSliceId) ?? null

  // Effekt-simulator ("Hva om jeg slår av...?")
  const activeSimulatable = useMemo(
    () => breakdown.consumers.filter((c) => c.watts >= 5),
    [breakdown.consumers]
  )

  const simulatedSavedW = useMemo(() => {
    let saved = 0
    for (const c of activeSimulatable) {
      if (simulatedOffIds.has(c.entityId)) saved += c.watts
    }
    return saved
  }, [activeSimulatable, simulatedOffIds])

  const simulatedPowerW =
    breakdown.totalMeterW !== null ? Math.max(0, breakdown.totalMeterW - simulatedSavedW) : null

  const remH = (3600 - (now.getMinutes() * 60 + now.getSeconds())) / 3600
  const simulatedForecastKwh =
    hourlyEnergyKwh !== null && simulatedPowerW !== null
      ? Number((hourlyEnergyKwh + (simulatedPowerW / 1000) * remH).toFixed(2))
      : hourlyForecastKwh

  const toggleSimulatedOff = (entityId: string) => {
    setSimulatedOffIds((prev) => {
      const next = new Set(prev)
      if (next.has(entityId)) next.delete(entityId)
      else next.add(entityId)
      return next
    })
  }

  const handleToggleLinked = (domain: 'climate' | 'switch' | 'light', entityId: string, isOn: boolean) => {
    if (domain === 'climate') {
      onCallService('climate', 'set_hvac_mode', { hvac_mode: isOn ? 'off' : 'heat' }, entityId)
    } else {
      onCallService(domain, isOn ? 'turn_off' : 'turn_on', {}, entityId)
    }
  }

  return (
    <div className="@container flex flex-col gap-4">
      {/* Intro-banner */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 relative overflow-hidden">
        <div className="absolute -right-20 -top-20 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
        <div className="flex flex-wrap items-center justify-between gap-4 relative">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500/25 via-cyan-500/20 to-violet-500/25 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">{t.consumersTitle}</h2>
              <p className="text-xs text-slate-400 mt-0.5">{t.consumersSub}</p>
            </div>
          </div>

          {/* 4 kompakte sammendragstall */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full @3xl:w-auto">
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.powerNow}</div>
              <div className="text-lg font-bold text-cyan-300 tabular-nums">
                {formatNumberNb(breakdown.totalMeterW, 0, locale)}{' '}
                <span className="text-xs font-medium text-slate-400">W</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.measuredLoad}</div>
              <div className="text-lg font-bold text-amber-300 tabular-nums">
                {formatNumberNb(breakdown.measuredSumW, 0, locale)}{' '}
                <span className="text-xs font-medium text-slate-400">W</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.unmeasuredLoad}</div>
              <div className="text-lg font-bold text-slate-200 tabular-nums">
                {formatNumberNb(breakdown.unmeasuredW, 0, locale)}{' '}
                <span className="text-xs font-medium text-slate-400">W</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.meteringCoverage}</div>
              <div className="text-lg font-bold text-emerald-400 tabular-nums">
                {formatNumberNb(breakdown.coveragePct, 1, locale)}
                <span className="text-xs font-medium text-slate-400"> %</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hovedvisning: Interaktiv Donut + Rangert forbruksliste */}
      <div className="grid grid-cols-1 @5xl:grid-cols-12 gap-4 items-stretch">
        {/* Venstre: Fancy interaktiv Donut & Strømflyt */}
        <section className="@5xl:col-span-5 glass-card rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-white">{cardTitle}</h3>
            </div>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {breakdown.activeCount} {t.activeConsumers.toLowerCase()}
            </span>
          </div>

          <div className="relative flex items-center justify-center my-2">
            <svg viewBox="0 0 220 220" className="w-full max-w-[260px] h-auto overflow-visible">
              {/* Subtil ytre pulsring */}
              <circle
                cx="110"
                cy="110"
                r="102"
                fill="none"
                stroke="rgba(34, 211, 238, 0.14)"
                strokeWidth="1"
                strokeDasharray="4 6"
              />
              {/* Bakgrunnsring */}
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="rgba(148, 163, 184, 0.1)"
                strokeWidth="22"
              />

              {/* Segmenter */}
              <g transform="rotate(-90 110 110)">
                {donutSegments.map((seg) => {
                  const isSelected = selectedSliceId === seg.id
                  const dimmed = selectedSliceId !== null && !isSelected
                  return (
                    <circle
                      key={seg.id}
                      cx="110"
                      cy="110"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isSelected ? 26 : 22}
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      strokeLinecap="butt"
                      opacity={dimmed ? 0.35 : 0.95}
                      className="transition-all duration-300 cursor-pointer"
                      onMouseEnter={() => setSelectedSliceId(seg.id)}
                      onMouseLeave={() => setSelectedSliceId(null)}
                      onClick={() => setSelectedSliceId((cur) => (cur === seg.id ? null : seg.id))}
                    />
                  )
                })}
              </g>
            </svg>

            {/* Senterinnhold */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-10 pointer-events-none">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 truncate max-w-[145px]">
                {selectedSlice ? selectedSlice.label : t.powerNow}
              </div>
              <div className="text-3xl font-bold text-white tabular-nums mt-0.5">
                {formatNumberNb(selectedSlice ? selectedSlice.watts : breakdown.totalMeterW, 0, locale)}
                <span className="text-sm font-medium text-cyan-300 ml-1">W</span>
              </div>
              <div className="text-xs font-medium text-slate-400 tabular-nums mt-0.5">
                {selectedSlice
                  ? `${formatNumberNb(selectedSlice.pct, 1, locale)} % ${t.ofTotal}`
                  : breakdown.totalMeterW !== null
                    ? `${formatNumberNb(breakdown.totalMeterW / 1000, 2, locale)} ${t.kwhPerHour}`
                    : '—'}
              </div>
            </div>
          </div>

          {/* Interaktiv legend */}
          <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-slate-800/80">
            {slices.map((s) => {
              const active = selectedSliceId === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  onMouseEnter={() => setSelectedSliceId(s.id)}
                  onMouseLeave={() => setSelectedSliceId(null)}
                  onClick={() => setSelectedSliceId((cur) => (cur === s.id ? null : s.id))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition cursor-pointer ${
                    active
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="truncate max-w-[130px]">{s.label}</span>
                  <span className="text-slate-400 tabular-nums font-medium">
                    {formatNumberNb(s.pct, 0, locale)}%
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Høyre: Rangert liste med animerte forbruksbarer og direktestyring */}
        <section className="@5xl:col-span-7 glass-card rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">{t.topConsumersTitle}</h3>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              {t.meteringCoverage}: {formatNumberNb(breakdown.coveragePct, 1, locale)} %
            </span>
          </div>

          {breakdown.consumers.length === 0 ? (
            <div className="rounded-xl bg-slate-900/60 border border-dashed border-slate-800 p-6 text-xs text-slate-400 text-center">
              {t.noPowerSensors}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {breakdown.consumers.map((c) => {
                const isSelected = selectedSliceId === c.entityId
                const barWidth = Math.max(c.watts > 0 ? 3 : 0, Math.min(100, c.sharePct))
                return (
                  <div
                    key={c.entityId}
                    onMouseEnter={() => setSelectedSliceId(c.entityId)}
                    onMouseLeave={() => setSelectedSliceId(null)}
                    className={`rounded-xl p-3.5 border transition ${
                      isSelected
                        ? 'bg-slate-800/80 border-slate-600'
                        : 'bg-slate-900/65 border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-3 h-3 rounded-full shrink-0 ${c.isActive ? 'animate-pulse' : 'opacity-40'}`}
                          style={{
                            backgroundColor: c.color,
                            boxShadow: c.isActive ? `0 0 12px ${c.color}` : 'none',
                          }}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{c.name}</div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-2">
                            <span className="truncate">{c.entityId}</span>
                            {c.linkedControl?.extraLabel && (
                              <span className="text-amber-300/90 font-medium tabular-nums shrink-0">
                                · {c.linkedControl.extraLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums">
                          <div className="text-base font-bold text-white">
                            {formatNumberNb(c.watts, 0, locale)}{' '}
                            <span className="text-xs font-medium text-slate-400">W</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {formatNumberNb(c.sharePct, 1, locale)} % ·{' '}
                            {formatNumberNb(c.kwhPerHour, 2, locale)} {t.kwhPerHour}
                          </div>
                        </div>

                        {c.linkedControl && (
                          <button
                            type="button"
                            disabled={serviceBusy === c.linkedControl.entityId || !canControl(c.linkedControl.entityId)}
                            onClick={() =>
                              handleToggleLinked(
                                c.linkedControl!.domain,
                                c.linkedControl!.entityId,
                                c.linkedControl!.isOn
                              )
                            }
                            title={c.linkedControl.isOn ? t.turnOffInHa : t.turnOnInHa}
                            className={`px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                              c.linkedControl.isOn
                                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300 hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-200'
                                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">
                              {c.linkedControl.isOn ? t.on : t.off}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Neon fremdriftsbar */}
                    <div className="h-2 rounded-full bg-slate-950/90 mt-2.5 overflow-hidden border border-slate-800/80">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${barWidth}%`,
                          background: `linear-gradient(90deg, ${c.color}aa 0%, ${c.color} 100%)`,
                          boxShadow: c.isActive ? `0 0 10px ${c.color}88` : 'none',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Øvrig / umålt last rad */}
          {breakdown.totalMeterW !== null && (
            <div
              onMouseEnter={() => setSelectedSliceId('__unmeasured__')}
              onMouseLeave={() => setSelectedSliceId(null)}
              className="rounded-xl p-3.5 bg-slate-950/60 border border-slate-800/80 mt-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full bg-slate-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-200">{t.unmeasuredLoad}</div>
                    <div className="text-[11px] text-slate-500">{t.unmeasuredDesc}</div>
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="text-base font-bold text-slate-200">
                    {formatNumberNb(breakdown.unmeasuredW, 0, locale)}{' '}
                    <span className="text-xs font-normal text-slate-400">W</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatNumberNb(
                      breakdown.totalMeterW > 0 ? (breakdown.unmeasuredW / breakdown.totalMeterW) * 100 : 0,
                      1,
                      locale
                    )}{' '}
                    % · {formatNumberNb(breakdown.unmeasuredW / 1000, 2, locale)} {t.kwhPerHour}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Bunnrad: Effekt-simulator + Enheter uten wattmåler */}
      <div className="grid grid-cols-1 @5xl:grid-cols-12 gap-4 items-start">
        {/* Effekt-simulator ("Hva om jeg slår av...?") */}
        <section className="@5xl:col-span-7 glass-card rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/35 text-violet-300 flex items-center justify-center">
                <SlidersHorizontal className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{t.whatIfTitle}</h3>
                <p className="text-xs text-slate-400">{t.whatIfSub(goals && formatNumberNb(goals.targetKwh, 1, locale))}</p>
              </div>
            </div>
            {simulatedOffIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSimulatedOffIds(new Set())}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300 hover:text-white transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t.resetSimulation}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {activeSimulatable.map((c) => {
              const simOff = simulatedOffIds.has(c.entityId)
              return (
                <button
                  key={c.entityId}
                  type="button"
                  onClick={() => toggleSimulatedOff(c.entityId)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition cursor-pointer ${
                    simOff
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 line-through decoration-emerald-400/70'
                      : 'bg-slate-900/75 border-slate-700/80 text-slate-200 hover:border-cyan-500/40'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.color }} />
                  <span>{c.name}</span>
                  <span className="tabular-nums font-semibold text-amber-300">
                    -{formatNumberNb(c.watts, 0, locale)} W
                  </span>
                </button>
              )
            })}
            {activeSimulatable.length === 0 && (
              <p className="text-xs text-slate-500">{t.noPowerSensors}</p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.savedPower}</div>
              <div className="text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
                -{formatNumberNb(simulatedSavedW, 0, locale)} <span className="text-xs font-normal">W</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.simulatedPower}</div>
              <div className="text-xl font-bold text-cyan-300 tabular-nums mt-0.5">
                {formatNumberNb(simulatedPowerW, 0, locale)} <span className="text-xs font-normal">W</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.simulatedForecast}</div>
              <div
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  goals && (simulatedForecastKwh ?? 0) > goals.targetKwh
                    ? 'text-rose-400'
                    : goals && (simulatedForecastKwh ?? 0) > goals.cutForecastKwh
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {formatNumberNb(simulatedForecastKwh, 2, locale)}{' '}
                <span className="text-xs font-normal">kWh</span>
              </div>
            </div>
          </div>
        </section>

        {/* Aktive varme-/strømenheter uten wattmåler */}
        <section className="@5xl:col-span-5 glass-card rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">{t.unmeteredActiveTitle}</h3>
              <p className="text-xs text-slate-400">{t.unmeteredActiveSub}</p>
            </div>
          </div>

          {breakdown.unmeteredActive.length === 0 ? (
            <div className="rounded-xl bg-slate-900/50 border border-dashed border-slate-800 p-4 text-xs text-slate-500">
              —
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {breakdown.unmeteredActive.map((dev) => {
                const isOn = dev.state !== 'off'
                return (
                  <div
                    key={dev.entityId}
                    className="rounded-xl bg-slate-900/65 border border-slate-800 px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Flame
                        className={`w-4 h-4 shrink-0 ${
                          dev.hvacAction === 'heating' || (dev.domain === 'switch' && isOn)
                            ? 'text-amber-400'
                            : 'text-slate-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{dev.name}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {dev.domain === 'climate' ? (
                            <>
                              {dev.currentTemp !== undefined && `${formatNumberNb(dev.currentTemp, 1, locale)} °C`}
                              {dev.targetTemp !== undefined &&
                                ` → ${formatNumberNb(dev.targetTemp, 1, locale)} °C`}
                              {dev.hvacAction && ` · ${dev.hvacAction}`}
                            </>
                          ) : (
                            dev.entityId
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={serviceBusy === dev.entityId || !canControl(dev.entityId)}
                      onClick={() => handleToggleLinked(dev.domain, dev.entityId, isOn)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-40 ${
                        isOn
                          ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {isOn ? t.on : t.off}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
