import { useState } from 'react'
import { BookOpen, Lightbulb, Moon, Sofa, Sun } from 'lucide-react'
import { useDraftValue } from '../../hooks/useDraftValue'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import { hsCss, kelvinCss, lightInfo } from '../../utils/light'
import { wheelColor, wheelPoint } from '../../utils/showcase'
import { DeviceCardHeader } from '../DeviceCardHeader'
import { Pill, Shell, Split, useShowcase, type ShowcaseCardProps } from './parts'
import { Ring } from './Ring'

const HUES = `conic-gradient(${[0, 60, 120, 180, 240, 300, 360].map(h => `hsl(${h} 100% 50%)`).join(', ')})`
const MOODS = [
  { id: 'night', icon: Moon, kelvin: 2200, brightness: 5 },
  { id: 'relax', icon: Sofa, kelvin: 2500, brightness: 40 },
  { id: 'read', icon: BookOpen, kelvin: 3500, brightness: 75 },
  { id: 'focus', icon: Sun, kelvin: 5500, brightness: 100 },
] as const

/** Light: color wheel inside a brightness ring, and a card that takes on the color of the lamp. */
export function AuraCard({ entityId, title }: ShowcaseCardProps) {
  const { t } = useLanguage()
  const { states, serviceBusy, onCallService } = useShowcase()
  const light = lightInfo(states[entityId])
  const locked = !light.available || !canControl(entityId)
  const [chosen, setChosen] = useState<'white' | 'color' | null>(null)
  const turnOn = (data: Record<string, unknown>) => onCallService('light', 'turn_on', data, entityId)
  const brightness = useDraftValue(light.brightnessPct, value => turnOn({ brightness_pct: value }))
  const color = useDraftValue<[number, number]>(light.showsColor ? light.hs : null, value => turnOn({ hs_color: value }))
  const kelvin = useDraftValue(light.showsColor ? null : light.kelvin, value => turnOn({ color_temp_kelvin: value }))

  const modes = [...(light.canTemp ? ['white' as const] : []), ...(light.canColor ? ['color' as const] : [])]
  const wanted = chosen ?? (light.showsColor ? 'color' : 'white')
  const mode = modes.includes(wanted) ? wanted : modes[0]
  const css = mode === 'color' && color.shown ? hsCss(...color.shown)
    : mode === 'white' && kelvin.shown !== null ? kelvinCss(kelvin.shown) : light.css
  const level = brightness.shown ?? (light.isOn ? 100 : 0)
  const span = light.maxKelvin - light.minKelvin
  const handle = mode === 'color' ? color.shown && wheelPoint(color.shown)
    : kelvin.shown !== null ? [50, 8 + (1 - (kelvin.shown - light.minKelvin) / span) * 84] : null

  const pick = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left - box.width / 2
    const y = event.clientY - box.top - box.height / 2
    if (mode === 'color') color.change(wheelColor(x, y, box.width / 2))
    else {
      const up = Math.min(1, Math.max(0, 0.5 - y / (box.height * 0.84)))
      kelvin.change(Math.round((light.minKelvin + up * span) / 50) * 50)
    }
  }
  const active = mode === 'color' ? color : kelvin
  const nudge = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
    if (!step || locked) return
    event.preventDefault()
    if (mode === 'color') color.change([((color.shown?.[0] ?? 0) + step * 5 + 360) % 360, color.shown?.[1] ?? 100])
    else kelvin.change(Math.min(light.maxKelvin, Math.max(light.minKelvin, (kelvin.shown ?? light.minKelvin) + step * 100)))
  }

  const wheel = mode ? (
    <div
      role="slider"
      tabIndex={locked ? -1 : 0}
      aria-label={`${title}: ${mode === 'color' ? t.light.hue : t.light.temperature}`}
      aria-disabled={locked}
      aria-valuemin={mode === 'color' ? 0 : light.minKelvin}
      aria-valuemax={mode === 'color' ? 360 : light.maxKelvin}
      aria-valuenow={mode === 'color' ? color.shown?.[0] : kelvin.shown ?? undefined}
      aria-valuetext={mode === 'color' ? (color.shown ? `${color.shown[0]}°, ${color.shown[1]} %` : '—') : kelvin.shown === null ? '—' : `${kelvin.shown} K`}
      className={`relative w-full h-full rounded-full border-2 border-white/15 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 transition-opacity duration-500 ${
        locked ? 'opacity-30' : light.isOn ? 'cursor-crosshair' : 'opacity-45 cursor-crosshair'
      }`}
      style={{
        touchAction: 'none',
        background: mode === 'color'
          ? `radial-gradient(circle closest-side, #fff, transparent 98%), ${HUES}`
          : `linear-gradient(180deg, ${[1, 0.75, 0.5, 0.25, 0].map(r => kelvinCss(light.minKelvin + span * r)).join(', ')})`,
        boxShadow: `0 0 ${10 + level * 0.6}px color-mix(in srgb, ${css} ${light.isOn ? 65 : 0}%, transparent)`,
      }}
      onPointerDown={event => {
        if (locked) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pick(event)
      }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event) }}
      onPointerUp={active.flush}
      onPointerCancel={active.cancel}
      onKeyDown={nudge}
    >
      {handle && (
        <span
          className="absolute w-9 h-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_2px_12px_rgba(0,0,0,0.55)] pointer-events-none"
          style={{ left: `${handle[0]}%`, top: `${handle[1]}%`, background: css }}
        />
      )}
    </div>
  ) : (
    <div
      className="w-full h-full rounded-full transition-all duration-500 flex items-center justify-center"
      style={light.isOn
        ? { background: `radial-gradient(circle, #fff, ${css} 45%, color-mix(in srgb, ${css} 25%, transparent) 72%, transparent)`, opacity: 0.25 + level / 135 }
        : { background: 'radial-gradient(circle, rgba(148,163,184,0.22), transparent 70%)' }}
    >
      <Lightbulb className={`w-14 h-14 ${light.isOn ? 'text-slate-900/70' : 'text-slate-500'}`} />
    </div>
  )

  const visual = light.canDim ? (
    <div className="relative">
      <Ring
        label={`${title}: ${t.light.brightness}`}
        control={{ ...brightness, shown: brightness.shown ?? (light.isOn ? null : 0) }}
        min={0} max={100} step={1} disabled={locked} dim={!light.isOn && !level}
        color={ratio => `color-mix(in srgb, ${css} ${Math.round(35 + ratio * 65)}%, #0f172a)`}
        format={value => `${value} %`}
      >
        {wheel}
      </Ring>
      <div className="absolute inset-x-0 bottom-0 text-center pointer-events-none">
        <span className="text-3xl font-bold text-white tabular-nums">{level}</span>
        <span className="text-sm text-slate-300 ml-1">%</span>
      </div>
    </div>
  ) : <div className="w-40 h-40 mx-auto">{wheel}</div>

  return (
    <Shell glow={css} power={light.isOn ? 0.3 + level / 140 : 0}>
      <DeviceCardHeader
        icon={Lightbulb}
        title={title}
        status={!light.available ? t.unavailable : !light.isOn ? t.off
          : [t.on, mode === 'white' && kelvin.shown !== null && `${Math.round(kelvin.shown)} K`, light.effect].filter(Boolean).join(' · ')}
        entityId={entityId}
        isOn={light.isOn}
        color={css}
        disabled={locked || serviceBusy === entityId}
        onToggle={() => onCallService('light', 'toggle', {}, entityId)}
      />
      <Split visual={visual}>
        {modes.length > 1 && (
          <div className="flex gap-2">
            {modes.map(id => <Pill key={id} label={t.light[id]} active={id === mode} onClick={() => setChosen(id)} />)}
          </div>
        )}
        {light.canDim && (
          <div className="grid grid-cols-2 gap-2">
            {MOODS.map(({ id, icon, kelvin: tone, brightness: pct }) => (
              <Pill
                key={id}
                icon={icon}
                label={t.showcase.moods[id]}
                disabled={locked}
                onClick={() => {
                  setChosen(null)
                  turnOn({
                    brightness_pct: pct,
                    ...(light.canTemp && { color_temp_kelvin: Math.min(light.maxKelvin, Math.max(light.minKelvin, tone)) }),
                  })
                }}
              />
            ))}
          </div>
        )}
        {light.effects.length > 0 && (
          <select
            aria-label={`${title}: ${t.light.effect}`}
            value={light.effect ?? ''}
            disabled={locked}
            onChange={event => turnOn({ effect: event.target.value })}
            className="w-full h-11 rounded-xl bg-slate-950/70 border border-white/10 px-3 text-sm text-white focus:outline-none focus:border-cyan-500 disabled:opacity-40"
          >
            <option value="" disabled>{t.light.pickEffect}</option>
            {light.effects.map(effect => <option key={effect} value={effect}>{effect}</option>)}
          </select>
        )}
      </Split>
    </Shell>
  )
}
