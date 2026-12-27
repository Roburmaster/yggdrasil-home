import { Flame, Gauge, Minus, Plus, Power, ToggleLeft, ToggleRight } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import { formatNumberNb, parseNumericState, secondsSince } from '../utils/format'
import { ArcGauge } from './ArcGauge'
import { canControl } from '../services/serverSync'

interface CustomEntityCardProps {
  card: DashboardCardConfig
  entity?: HAEntityState
  nowMs: number
  serviceBusy: string | null
  onCallService: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId: string
  ) => void
}

export function CustomEntityCard({
  card,
  entity,
  nowMs,
  serviceBusy,
  onCallService,
}: CustomEntityCardProps) {
  const { t, locale } = useLanguage()
  const entityId = card.entityId ?? ''
  const domain = entityId.split('.')[0] ?? ''
  const title = card.customTitle || String(entity?.attributes.friendly_name ?? entityId)
  const unit = String(entity?.attributes.unit_of_measurement ?? '')
  const numericVal = parseNumericState(entity)
  const ageSec = secondsSince(entity?.last_updated, nowMs)
  const style = card.entityStyle ?? 'stat'

  // Stil 1: Buemåler for numerisk sensor
  if (style === 'gauge') {
    const maxVal = card.gaugeMax ?? (unit === 'W' ? 3000 : unit === '°C' ? 40 : unit === '%' ? 100 : 10)
    return (
      <ArcGauge
        title={title}
        subtitle={entityId}
        value={numericVal}
        displayValue={formatNumberNb(numericVal, unit === 'W' ? 0 : 1, locale)}
        unit={unit}
        min={0}
        max={maxVal}
        tone="cyan"
        footer={
          <div className="flex items-center justify-between text-slate-400">
            <span className="truncate">{entityId}</span>
            {ageSec !== null && <span className="tabular-nums shrink-0">{t.updatedAgo(ageSec)}</span>}
          </div>
        }
      />
    )
  }

  // Stil 2: Termostat (climate.*)
  if (style === 'climate' && domain === 'climate') {
    const isOn = entity?.state !== 'off' && entity?.state !== 'unavailable'
    const currentTemp =
      typeof entity?.attributes.current_temperature === 'number'
        ? entity.attributes.current_temperature
        : null
    const targetTemp =
      typeof entity?.attributes.temperature === 'number' ? entity.attributes.temperature : null
    const action = String(entity?.attributes.hvac_action ?? entity?.state ?? '')

    return (
      <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pr-9">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
              <p className="text-xs text-slate-400 tabular-nums">
                {t.roomLabel}: {formatNumberNb(currentTemp, 1, locale)} °C · {action}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!entity || serviceBusy === entityId || !canControl(entityId)}
            onClick={() =>
              onCallService('climate', 'set_hvac_mode', { hvac_mode: isOn ? 'off' : 'heat' }, entityId)
            }
            className={`w-10 h-10 rounded-xl border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
              isOn
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <Power className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2">
          <button
            type="button"
            disabled={targetTemp === null || serviceBusy === entityId || !canControl(entityId)}
            onClick={() =>
              targetTemp !== null &&
              onCallService('climate', 'set_temperature', { temperature: targetTemp - 0.5 }, entityId)
            }
            className="w-10 h-10 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-slate-500 cursor-pointer disabled:opacity-40"
          >
            <Minus className="w-4 h-4" />
          </button>
          <div className="text-center">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.targetTemp}</div>
            <div className="text-xl font-bold text-white tabular-nums">
              {formatNumberNb(targetTemp, 1, locale)} <span className="text-sm text-slate-400">°C</span>
            </div>
          </div>
          <button
            type="button"
            disabled={targetTemp === null || serviceBusy === entityId || !canControl(entityId)}
            onClick={() =>
              targetTemp !== null &&
              onCallService('climate', 'set_temperature', { temperature: targetTemp + 0.5 }, entityId)
            }
            className="w-10 h-10 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-slate-500 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </section>
    )
  }

  // Stil 3: Bryter / Toggle (switch, light, input_boolean, fan)
  if (style === 'toggle') {
    const isOn = entity?.state === 'on'
    return (
      <section className="glass-card rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          <p className="text-xs text-slate-400 truncate mt-0.5">{entityId}</p>
          <span
            className={`inline-block mt-2 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
              isOn
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-slate-800/80 border-slate-700 text-slate-400'
            }`}
          >
            {isOn ? t.on : entity?.state === 'off' ? t.off : entity?.state ?? t.unavailable}
          </span>
        </div>

        <button
          type="button"
          disabled={!entity || serviceBusy === entityId || !canControl(entityId)}
          onClick={() => onCallService(domain || 'homeassistant', 'toggle', {}, entityId)}
          className={`mr-8 px-3.5 py-2.5 rounded-xl border flex items-center gap-2 text-xs font-semibold transition cursor-pointer disabled:opacity-40 ${
            isOn
              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
          }`}
        >
          {isOn ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
          <span>{isOn ? t.on : t.off}</span>
        </button>
      </section>
    )
  }

  // Stil 4 (Standard): Rent verdikort
  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 pr-11">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
        <span className="font-medium text-slate-200 truncate">{title}</span>
      </div>

      <div className="flex items-baseline gap-1.5">
        <span className="text-3xl font-bold text-white tabular-nums">
          {numericVal !== null
            ? formatNumberNb(numericVal, unit === 'W' || unit === '%' ? 0 : 2, locale)
            : entity?.state ?? t.unavailable}
        </span>
        {unit && <span className="text-sm font-medium text-cyan-300">{unit}</span>}
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800/70">
        <span className="truncate">{entityId}</span>
        {ageSec !== null && <span className="tabular-nums shrink-0">{t.updatedAgo(ageSec)}</span>}
      </div>
    </section>
  )
}
