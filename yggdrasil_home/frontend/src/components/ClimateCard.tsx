import { Flame, Minus, Plus, Snowflake } from 'lucide-react'
import { useDraftValue } from '../hooks/useDraftValue'
import { useLanguage } from '../i18n/LanguageContext'
import { canControl } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'
import { climateInfo, stepTemperature } from '../utils/climate'
import { formatNumberNb } from '../utils/format'
import { DeviceCardHeader } from './DeviceCardHeader'
import { SliderControl } from './TouchSlider'

// Leaves time for several presses on + or − before the temperature is sent.
const STEP_DELAY_MS = 700
const TRACK = 'linear-gradient(90deg, #0ea5e9, #22c55e 45%, #f59e0b 70%, #ef4444)'

interface ClimateCardProps {
  title: string
  entityId: string
  entity?: HAEntityState
  busy: boolean
  onCallService: (domain: string, service: string, data: Record<string, unknown>, entityId: string) => void
}

export function ClimateCard({ title, entityId, entity, busy, onCallService }: ClimateCardProps) {
  const { t, locale } = useLanguage()
  const climate = climateInfo(entity)
  const locked = !climate.available || !canControl(entityId)
  const setMode = (mode: string) => onCallService('climate', 'set_hvac_mode', { hvac_mode: mode }, entityId)
  const target = useDraftValue(
    climate.target,
    (temperature) => onCallService('climate', 'set_temperature', { temperature }, entityId),
    STEP_DELAY_MS
  )
  const labels: Record<string, string> = t.climate.states
  const label = (key: string) => labels[key] ?? key
  const cooling = climate.action === 'cooling' || climate.mode === 'cool'
  const color = climate.action === 'heating' || climate.action === 'preheating' ? '#fbbf24' : cooling ? '#38bdf8' : '#cbd5e1'
  const temperature = (value: number | null) => formatNumberNb(value, 1, locale)
  const range = climate.target === null && climate.low !== null && climate.high !== null
  const step = (direction: 1 | -1) => {
    if (target.shown !== null) target.change(stepTemperature(target.shown, direction, climate))
  }
  const stepButton =
    'w-12 h-12 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 flex items-center justify-center shrink-0 hover:border-slate-500 active:scale-95 transition cursor-pointer disabled:opacity-40 disabled:cursor-default'

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex-1 flex flex-col gap-4">
      <DeviceCardHeader
        icon={cooling ? Snowflake : Flame}
        title={title}
        status={
          !climate.available ? t.unavailable : !climate.isOn ? t.off : label(climate.action ?? climate.mode)
        }
        entityId={entityId}
        isOn={climate.isOn}
        color={color}
        disabled={locked || busy}
        onToggle={() => setMode(climate.isOn ? 'off' : climate.onMode)}
      />

      <div className="flex items-center gap-3">
        <div className="shrink-0 pr-3 border-r border-slate-700/70">
          <div className="text-[11px] text-slate-400">{t.climate.measured}</div>
          <div className="text-lg font-semibold text-slate-300 tabular-nums whitespace-nowrap">
            {temperature(climate.measured)} <span className="text-xs text-slate-500">°C</span>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-end gap-2 sm:gap-3 min-w-0">
          {!range && (
            <button
              type="button"
              aria-label={`${title}: ${t.climate.lower}`}
              disabled={locked || target.shown === null || target.shown <= climate.min}
              onClick={() => step(-1)}
              className={stepButton}
            >
              <Minus className="w-5 h-5" />
            </button>
          )}
          <div className="text-center min-w-0">
            <div className="text-[11px] font-medium text-amber-200">{t.targetTemp}</div>
            <div className="text-2xl font-bold text-white tabular-nums whitespace-nowrap">
              {range ? `${temperature(climate.low)}–${temperature(climate.high)}` : temperature(target.shown)}{' '}
              <span className="text-sm font-medium text-slate-400">°C</span>
            </div>
          </div>
          {!range && (
            <button
              type="button"
              aria-label={`${title}: ${t.climate.raise}`}
              disabled={locked || target.shown === null || target.shown >= climate.max}
              onClick={() => step(1)}
              className={stepButton}
            >
              <Plus className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {climate.target !== null && climate.max > climate.min && (
        <div>
          <SliderControl
            label={`${title}: ${t.targetTemp}`}
            control={target}
            min={climate.min}
            max={climate.max}
            step={climate.step}
            disabled={locked}
            track={TRACK}
            format={(v) => `${temperature(v)} °C`}
          />
          <div className="flex justify-between text-[11px] text-slate-500 tabular-nums mt-1">
            <span>{formatNumberNb(climate.min, 0, locale)} °C</span>
            <span>{formatNumberNb(climate.max, 0, locale)} °C</span>
          </div>
        </div>
      )}

      {climate.modes.length > 2 && (
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-950/60 border border-slate-800">
          {climate.modes.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={mode === climate.mode}
              disabled={locked || busy}
              onClick={() => setMode(mode)}
              className={`flex-1 h-9 px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer disabled:opacity-40 ${
                mode === climate.mode ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label(mode)}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
