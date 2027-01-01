import { FileCode2, Flame, Minus, Plus, Power, ShieldAlert, ShieldCheck } from 'lucide-react'
import { EFFEKTVAKT_RULES } from '../config/haEntities'
import { usePowerGoals } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import { useCardTitle } from './CardTitle'
import type { HAEntityState } from '../types/ha'
import { formatNumberNb, bindingValue, parseNumericState } from '../utils/format'
import { canControl } from '../services/serverSync'

interface EffektvaktCardProps {
  onLoadPlan?: () => void
  effektkuttEntity?: HAEntityState
  savedTempEntity?: HAEntityState
  tvClimate?: HAEntityState
  tvPowerEntity?: HAEntityState
  tvCurrentEntity?: HAEntityState
  tvVoltageEntity?: HAEntityState
  hourlyForecastKwh: number | null
  hourlyEnergyKwh: number | null
  serviceBusy: string | null
  onSetTemp: (temp: number) => void
  onSetMode: (mode: 'heat' | 'off') => void
  onToggleEffektkutt: () => void
  onOpenYamlPackage?: () => void
}

export function EffektvaktCard({
  onLoadPlan,
  effektkuttEntity,
  savedTempEntity,
  tvClimate,
  tvPowerEntity,
  tvCurrentEntity,
  tvVoltageEntity,
  hourlyForecastKwh,
  hourlyEnergyKwh,
  serviceBusy,
  onSetTemp,
  onSetMode,
  onToggleEffektkutt,
  onOpenYamlPackage,
}: EffektvaktCardProps) {
  const { t, locale } = useLanguage()
  const cardTitle = useCardTitle(t.effektvaktTitle)
  const goals = usePowerGoals()
  const kwh = (value: number) => formatNumberNb(value, 1, locale)
  const isCutActive = effektkuttEntity?.state === 'on'
  const savedTemp = parseNumericState(savedTempEntity)

  const hvacMode = tvClimate?.state ?? 'unavailable'
  const isHeatingMode = hvacMode === 'heat'
  const hvacAction = String(tvClimate?.attributes.hvac_action ?? '')
  const currentTemp =
    typeof tvClimate?.attributes.current_temperature === 'number'
      ? tvClimate.attributes.current_temperature
      : null
  const targetTemp =
    typeof tvClimate?.attributes.temperature === 'number' ? tvClimate.attributes.temperature : null

  const tvPower = bindingValue(tvPowerEntity)
  const tvCurrent = parseNumericState(tvCurrentEntity)
  const tvVoltage = parseNumericState(tvVoltageEntity)

  const nearCut =
    !isCutActive && goals !== null &&
    ((hourlyForecastKwh !== null && hourlyForecastKwh >= goals.nearForecastKwh) ||
      (hourlyEnergyKwh !== null && hourlyEnergyKwh >= goals.nearHourlyKwh))

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-4 flex-1">
      {/* Topp: Effektvakt status */}
      <div className="flex items-start justify-between gap-3 pr-8">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              isCutActive
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                : nearCut
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                  : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}
          >
            {isCutActive ? <ShieldAlert className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{cardTitle}</h2>
            <p className="text-xs text-slate-400">
              {isCutActive
                ? t.effektvaktCutActive(EFFEKTVAKT_RULES.cutTargetTempC)
                : nearCut
                  ? t.effektvaktNearCut
                  : t.effektvaktReady}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={serviceBusy === 'effektkutt' || !canControl(effektkuttEntity?.entity_id)}
          onClick={onToggleEffektkutt}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
            isCutActive
              ? 'bg-rose-500/20 border-rose-500/40 text-rose-200 hover:bg-rose-500/30'
              : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-500'
          }`}
        >
          {isCutActive ? t.cutOn : t.standby}
        </button>
      </div>

      {/* TV-rom Panelovn kontrollkort */}
      <div className="rounded-xl bg-slate-900/65 border border-slate-800/90 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Flame
              className={`w-4 h-4 shrink-0 ${
                hvacAction === 'heating' || (tvPower !== null && tvPower > 50)
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            />
            <div className="truncate">
              <div className="text-xs font-semibold text-slate-100 truncate">
                {String(tvClimate?.attributes.friendly_name ?? t.panelHeaterTvRoom)}
              </div>
              <div className="text-[11px] text-slate-400">
                {t.roomLabel}:{' '}
                <span className="text-slate-200 font-medium tabular-nums">
                  {formatNumberNb(currentTemp, 1, locale)} °C
                </span>
                {savedTemp !== null && (
                  <span className="ml-2 text-slate-500">
                    · {t.savedLabel}:{' '}
                    <span className="text-slate-300 tabular-nums">
                      {formatNumberNb(savedTemp, 1, locale)} °C
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={serviceBusy === 'tv_mode' || !tvClimate || !canControl(tvClimate.entity_id)}
            onClick={() => onSetMode(isHeatingMode ? 'off' : 'heat')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center border transition cursor-pointer disabled:opacity-40 ${
              isHeatingMode
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Power className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 bg-slate-950/60 border border-slate-800/80 rounded-xl px-3 py-2">
          <button
            type="button"
            disabled={targetTemp === null || serviceBusy === 'tv_temp' || !canControl(tvClimate?.entity_id)}
            onClick={() => targetTemp !== null && onSetTemp(targetTemp - 0.5)}
            aria-label="-0.5"
            className="w-11 h-11 rounded-lg bg-slate-900 border border-slate-700/80 hover:border-slate-500 text-slate-200 flex items-center justify-center active:scale-95 transition cursor-pointer disabled:opacity-40"
          >
            <Minus className="w-4 h-4" />
          </button>

          <div className="text-center">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.targetTemp}</div>
            <div className="text-xl font-bold text-white tabular-nums">
              {formatNumberNb(targetTemp, 1, locale)}{' '}
              <span className="text-sm font-medium text-slate-400">°C</span>
            </div>
          </div>

          <button
            type="button"
            disabled={targetTemp === null || serviceBusy === 'tv_temp' || !canControl(tvClimate?.entity_id)}
            onClick={() => targetTemp !== null && onSetTemp(targetTemp + 0.5)}
            aria-label="+0.5"
            className="w-11 h-11 rounded-lg bg-slate-900 border border-slate-700/80 hover:border-slate-500 text-slate-200 flex items-center justify-center active:scale-95 transition cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="rounded-lg bg-slate-950/45 py-1.5 px-2 border border-slate-800/60">
            <div className="text-[10px] text-slate-500 uppercase">{t.powerLabel}</div>
            <div className="text-xs font-semibold text-amber-300 tabular-nums mt-0.5">
              {formatNumberNb(tvPower, 0, locale)} W
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/45 py-1.5 px-2 border border-slate-800/60">
            <div className="text-[10px] text-slate-500 uppercase">{t.currentLabel}</div>
            <div className="text-xs font-semibold text-slate-200 tabular-nums mt-0.5">
              {formatNumberNb(tvCurrent, 2, locale)} A
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/45 py-1.5 px-2 border border-slate-800/60">
            <div className="text-[10px] text-slate-500 uppercase">{t.voltageLabel}</div>
            <div className="text-xs font-semibold text-slate-200 tabular-nums mt-0.5">
              {formatNumberNb(tvVoltage, 1, locale)} V
            </div>
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-400 leading-relaxed bg-slate-900/40 rounded-xl px-3 py-2 border border-slate-800/60 flex flex-wrap items-center justify-between gap-2">
        {!goals ? <span>{t.powerLimit.notChosen}</span> : <div className="flex flex-col gap-0.5">
          <div>
            <span className="text-rose-400 font-medium">{t.cutRuleLabel}</span> {t.cutRuleText(kwh(goals.cutForecastKwh), kwh(goals.cutHourlyKwh))}
          </div>
          <div>
            <span className="text-emerald-400 font-medium">{t.resetRuleLabel}</span> {t.resetRuleText(kwh(goals.resetForecastKwh))}
          </div>
        </div>}
        {onLoadPlan && (
          <button
            type="button"
            onClick={onLoadPlan}
            className="rounded-lg border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 px-3 py-2 font-semibold transition cursor-pointer"
          >
            {t.loadControl.title}
          </button>
        )}
        {onOpenYamlPackage && (
          <button
            type="button"
            onClick={onOpenYamlPackage}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold transition cursor-pointer shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>{t.haPackage.openBtn}</span>
          </button>
        )}
      </div>
    </section>
  )
}
