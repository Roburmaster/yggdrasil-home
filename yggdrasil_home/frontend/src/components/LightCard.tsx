import { useState } from 'react'
import { Lightbulb } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { canControl } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'
import { hsCss, kelvinCss, lightInfo } from '../utils/light'
import { DeviceCardHeader } from './DeviceCardHeader'
import { TouchSlider } from './TouchSlider'

type Panel = 'white' | 'color' | 'effect'

const SWATCHES: Array<[number, number]> = [
  [0, 100], [28, 100], [50, 100], [120, 100], [180, 100], [225, 100], [275, 100], [320, 80],
]
const HUE_TRACK = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((h) => hsCss(h, 100)).join(', ')})`

interface LightCardProps {
  title: string
  entityId: string
  entity?: HAEntityState
  busy: boolean
  onCallService: (domain: string, service: string, data: Record<string, unknown>, entityId: string) => void
}

/** Shows only the controls that the light reports support for. */
export function LightCard({ title, entityId, entity, busy, onCallService }: LightCardProps) {
  const { t } = useLanguage()
  const light = lightInfo(entity)
  const [chosenPanel, setChosenPanel] = useState<Panel | null>(null)
  const locked = !light.available || !canControl(entityId)
  const turnOn = (data: Record<string, unknown>) => onCallService('light', 'turn_on', data, entityId)

  const panels: Array<{ id: Panel; label: string }> = [
    ...(light.canTemp ? [{ id: 'white' as const, label: t.light.white }] : []),
    ...(light.canColor ? [{ id: 'color' as const, label: t.light.color }] : []),
    ...(light.effects.length ? [{ id: 'effect' as const, label: t.light.effect }] : []),
  ]
  const wanted = chosenPanel ?? (light.showsColor ? 'color' : 'white')
  const panel = (panels.find((p) => p.id === wanted) ?? panels[0])?.id
  const [hue, saturation] = light.hs ?? [0, 100]
  const temperatures = [0, 0.25, 0.5, 0.75, 1].map((r) =>
    kelvinCss(light.minKelvin + (light.maxKelvin - light.minKelvin) * r)
  )

  const status = !light.available
    ? t.unavailable
    : !light.isOn
      ? t.off
      : [
          t.on,
          light.brightnessPct !== null && `${light.brightnessPct} %`,
          !light.showsColor && light.kelvin !== null && `${Math.round(light.kelvin)} K`,
        ].filter(Boolean).join(' · ')

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex-1 flex flex-col gap-4">
      <DeviceCardHeader
        icon={Lightbulb}
        title={title}
        status={status}
        entityId={entityId}
        isOn={light.isOn}
        color={light.css}
        disabled={locked || busy}
        onToggle={() => onCallService('light', 'toggle', {}, entityId)}
      />

      {light.canDim && (
        <TouchSlider
          label={`${title}: ${t.light.brightness}`}
          value={light.brightnessPct}
          min={1}
          max={100}
          disabled={locked}
          track="rgb(2 6 23 / 0.65)"
          fill={`linear-gradient(90deg, color-mix(in srgb, ${light.css} 35%, #0f172a), ${light.css})`}
          format={(v) => `${v} %`}
          onCommit={(v) => turnOn({ brightness_pct: v })}
        />
      )}

      {panel && (
        <div className="flex flex-col gap-3">
          {panels.length > 1 && (
            <div className="flex gap-1 p-1 rounded-xl bg-slate-950/60 border border-slate-800">
              {panels.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={p.id === panel}
                  onClick={() => setChosenPanel(p.id)}
                  className={`flex-1 h-9 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    p.id === panel ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}

          {panel === 'white' && (
            <TouchSlider
              label={`${title}: ${t.light.temperature}`}
              value={light.showsColor ? null : light.kelvin}
              min={light.minKelvin}
              max={light.maxKelvin}
              step={50}
              disabled={locked}
              track={`linear-gradient(90deg, ${temperatures.join(', ')})`}
              format={(v) => `${v} K`}
              onCommit={(v) => turnOn({ color_temp_kelvin: v })}
            />
          )}

          {panel === 'color' && (
            <>
              <div className="grid grid-cols-8 justify-items-center gap-1.5">
                {SWATCHES.map(([h, s]) => {
                  const active = light.showsColor && Math.abs(hue - h) < 4 && Math.abs(saturation - s) < 6
                  return (
                    <button
                      key={h}
                      type="button"
                      disabled={locked}
                      aria-label={`${title}: ${t.light.hue} ${h}°`}
                      aria-pressed={active}
                      onClick={() => turnOn({ hs_color: [h, s] })}
                      className={`w-full max-w-9 aspect-square rounded-full border-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                        active ? 'border-white' : 'border-white/15 hover:border-white/50'
                      }`}
                      style={{ background: hsCss(h, s) }}
                    />
                  )
                })}
              </div>
              <TouchSlider
                label={`${title}: ${t.light.hue}`}
                value={light.showsColor ? hue : null}
                min={0}
                max={360}
                disabled={locked}
                track={HUE_TRACK}
                format={(v) => `${Math.round(v)}°`}
                onCommit={(v) => turnOn({ hs_color: [v, light.showsColor ? saturation : 100] })}
              />
              <TouchSlider
                label={`${title}: ${t.light.saturation}`}
                value={light.showsColor ? saturation : null}
                min={0}
                max={100}
                disabled={locked}
                track={`linear-gradient(90deg, #fff, ${hsCss(hue, 100)})`}
                format={(v) => `${Math.round(v)} %`}
                onCommit={(v) => turnOn({ hs_color: [hue, v] })}
              />
            </>
          )}

          {panel === 'effect' && (
            <select
              aria-label={`${title}: ${t.light.effect}`}
              value={light.effect ?? ''}
              disabled={locked}
              onChange={(e) => turnOn({ effect: e.target.value })}
              className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3 text-sm text-white focus:outline-none focus:border-cyan-500 disabled:opacity-40"
            >
              <option value="" disabled>{t.light.pickEffect}</option>
              {light.effects.map((effect) => (
                <option key={effect} value={effect}>{effect}</option>
              ))}
            </select>
          )}
        </div>
      )}
    </section>
  )
}
