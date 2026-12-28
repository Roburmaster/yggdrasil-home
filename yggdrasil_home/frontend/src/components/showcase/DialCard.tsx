import { Flame, Minus, Plus, Snowflake } from 'lucide-react'
import { useDraftValue } from '../../hooks/useDraftValue'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import { climateInfo, stepTemperature } from '../../utils/climate'
import { formatNumberNb } from '../../utils/format'
import { DeviceCardHeader } from '../DeviceCardHeader'
import { Particles } from './Particles'
import { Pill, Shell, Split, useShowcase, type ShowcaseCardProps } from './parts'
import { Ring } from './Ring'

const STEP_DELAY_MS = 700
const STOPS = ['#38bdf8', '#2dd4bf', '#fbbf24', '#fb7c3c', '#ef4444']

function warmth(ratio: number) {
  const at = Math.min(STOPS.length - 1.001, Math.max(0, ratio * (STOPS.length - 1)))
  const i = Math.floor(at)
  return `color-mix(in srgb, ${STOPS[i + 1]} ${Math.round((at - i) * 100)}%, ${STOPS[i]})`
}

/** Thermostat as a round dial. Embers rise while it heats, and the ring pulses towards the set temperature. */
export function DialCard({ entityId, title }: ShowcaseCardProps) {
  const { t, locale } = useLanguage()
  const { states, serviceBusy, onCallService } = useShowcase()
  const climate = climateInfo(states[entityId])
  const locked = !climate.available || !canControl(entityId)
  const target = useDraftValue(
    climate.target,
    temperature => onCallService('climate', 'set_temperature', { temperature }, entityId),
    STEP_DELAY_MS
  )
  const labels: Record<string, string> = t.climate.states
  const label = (key: string) => labels[key] ?? key
  const heating = climate.action === 'heating' || climate.action === 'preheating'
  const cooling = climate.action === 'cooling'
  const degrees = (value: number | null) => formatNumberNb(value, 1, locale)
  const range = climate.target === null && climate.low !== null && climate.high !== null
  const glow = heating ? '#fb923c' : cooling ? '#38bdf8' : '#94a3b8'
  const setMode = (mode: string) => onCallService('climate', 'set_hvac_mode', { hvac_mode: mode }, entityId)
  const step = (direction: 1 | -1) => {
    if (target.shown !== null) target.change(stepTemperature(target.shown, direction, climate))
  }

  return (
    <Shell
      glow={glow}
      power={heating || cooling ? 0.85 : climate.isOn ? 0.2 : 0}
      backdrop={(heating || cooling) && (
        <Particles kind={heating ? 'embers' : 'cool'} strength={0.8} className="absolute inset-0 w-full h-full pointer-events-none" />
      )}
    >
      <DeviceCardHeader
        icon={cooling || climate.mode === 'cool' ? Snowflake : Flame}
        title={title}
        status={!climate.available ? t.unavailable : !climate.isOn ? t.off : label(climate.action ?? climate.mode)}
        entityId={entityId}
        isOn={climate.isOn}
        color={heating ? '#fdba74' : cooling ? '#7dd3fc' : '#cbd5e1'}
        disabled={locked || serviceBusy === entityId}
        onToggle={() => setMode(climate.isOn ? 'off' : climate.onMode)}
      />
      <Split
        visual={
          <Ring
            label={`${title}: ${t.targetTemp}`}
            control={target} min={climate.min} max={climate.max} step={climate.step}
            disabled={locked || target.shown === null}
            color={warmth} marker={climate.measured} working={heating || cooling} dim={!climate.isOn}
            format={value => `${degrees(value)} °C`}
          >
            <span className="text-[11px] font-medium text-amber-200">{t.targetTemp}</span>
            <span className={`${range ? 'text-3xl' : 'text-5xl'} font-bold text-white tabular-nums tracking-tight leading-none mt-1`}>
              {range ? `${degrees(climate.low)}–${degrees(climate.high)}` : degrees(target.shown)}
              <span className="text-lg font-medium text-slate-400 align-top ml-0.5">°</span>
            </span>
            <span className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-300 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-slate-200" />
              {t.climate.measured} {degrees(climate.measured)}°
            </span>
          </Ring>
        }
      >
        {!range && (
          <div className="flex gap-2">
            {([-1, 1] as const).map(direction => (
              <button
                key={direction}
                type="button"
                aria-label={`${title}: ${direction < 0 ? t.climate.lower : t.climate.raise}`}
                disabled={locked || target.shown === null || (direction < 0 ? target.shown <= climate.min : target.shown >= climate.max)}
                onClick={() => step(direction)}
                className="flex-1 h-14 rounded-xl bg-slate-950/50 border border-white/10 text-white flex items-center justify-center active:scale-95 hover:border-white/25 transition cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                {direction < 0 ? <Minus className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
              </button>
            ))}
          </div>
        )}
        {climate.modes.length > 2 && (
          <div className="flex flex-wrap gap-2">
            {climate.modes.map(mode => (
              <Pill
                key={mode} label={label(mode)} active={mode === climate.mode}
                disabled={locked || serviceBusy === entityId} onClick={() => setMode(mode)}
              />
            ))}
          </div>
        )}
      </Split>
    </Shell>
  )
}
