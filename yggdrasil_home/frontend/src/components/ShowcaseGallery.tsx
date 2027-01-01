import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { createInitialDemoStates } from '../services/demoData'
import type { HAEntityState } from '../types/ha'
import type { ShowcaseStyle } from '../types/layout'
import { fitsRoom, SHOWCASE_STYLES, showcaseStyleFor } from '../utils/showcase'
import { LazyClock } from './LazyClock'
import { LazyShowcase } from './LazyShowcase'
import { MeterCard } from './MeterCard'
import type { ShowcaseContext } from './showcase/parts'

const SAMPLES: Record<ShowcaseStyle, string[]> = {
  aura: ['light.demo_living_room'],
  dial: ['climate.demo_bedroom_heater'],
  window: ['cover.demo_blinds'],
  turbine: ['fan.demo_ceiling'],
  sky: ['weather.demo_home'],
  stage: ['media_player.demo_speaker'],
  orbit: ['sensor.demo_climate_temperature'],
  room: ['light.demo_living_room', 'climate.demo_bedroom_heater', 'cover.demo_blinds', 'fan.demo_ceiling'],
}

const HOUR = 3600000

/** Examples only. Nothing here reads from or sends to Home Assistant. */
function sampleContext(now: number): ShowcaseContext {
  const states = createInitialDemoStates()
  const climate = states['climate.demo_bedroom_heater']
  if (climate) {
    states[climate.entity_id] = { ...climate, attributes: { ...climate.attributes, temperature: 21.5, hvac_action: 'heating' } }
  }
  const wave = (at: number) => 20.5 + 2.2 * Math.sin(at / (4 * HOUR))
  return {
    states,
    nowMs: now,
    serviceBusy: null,
    loadHistory: async ids => Object.fromEntries(ids.map(id => [
      id, Array.from({ length: 97 }, (_, i) => now - (96 - i) * HOUR / 4).map(ts => ({ ts, value: wave(ts) })),
    ])),
    subscribeForecast: (_id, kind, onForecast) => {
      const step = kind === 'hourly' ? HOUR : 24 * HOUR
      onForecast(Array.from({ length: kind === 'hourly' ? 24 : 6 }, (_, i) => ({
        time: now + i * step, condition: i % 3 ? 'partlycloudy' : 'sunny', temperature: 14 + 5 * Math.sin(i / 4), low: 8, rain: 0, chance: 10,
      })))
      return () => {}
    },
    assetUrl: () => null,
    onCallService: () => {},
  }
}

interface ShowcaseGalleryProps {
  states: Record<string, HAEntityState>
  onPick: (style: ShowcaseStyle) => void
  /** The main meter as a living core. It needs no choice of device. */
  onPickCore: () => void
  onPickClock: () => void
}

/** The animated cards as they look, each with an example device. */
export function ShowcaseGallery({ states, onPick, onPickCore, onPickClock }: ShowcaseGalleryProps) {
  const { t } = useLanguage()
  const [context] = useState(() => sampleContext(Date.now()))
  const entities = Object.values(states)
  const available = new Set(entities.map(entity => showcaseStyleFor(entity.entity_id, entity)))
  const usable = (style: ShowcaseStyle) =>
    style === 'room' ? entities.some(entity => fitsRoom(entity.entity_id, entity)) : available.has(style)

  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{t.showcase.gallery}</h3>
      <p className="text-xs text-slate-400 mt-1 mb-2.5">{t.showcase.galleryHint}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <div data-card-style="core" className="relative rounded-xl border border-slate-800 bg-slate-900/75 overflow-hidden transition hover:border-cyan-500/50">
          <div inert aria-hidden="true" className="h-40 overflow-hidden pointer-events-none">
            <div className="flex" style={{ zoom: 0.5 }}>
              <MeterCard core title={t.powerNow} value={3420} displayValue="3 420" unit="W" max={8000} tone="cyan" />
            </div>
          </div>
          <div className="px-2.5 py-2 border-t border-slate-800 text-xs font-semibold text-white leading-snug">{t.cardForm.looks.core} · {t.powerNow}</div>
          <button
            type="button"
            aria-label={t.cardForm.looks.core}
            onClick={onPickCore}
            className="absolute inset-0 rounded-xl cursor-pointer focus-visible:ring-2 focus-visible:ring-cyan-400/70 outline-none"
          />
        </div>
        <div data-card-style="clock" className="relative rounded-xl border border-slate-800 bg-slate-900/75 overflow-hidden transition hover:border-cyan-500/50">
          <div inert aria-hidden="true" className="h-40 overflow-hidden pointer-events-none">
            <div className="flex" style={{ zoom: 0.5 }}>
              <LazyClock card={{ id: 'sample', type: 'builtin', builtinKind: 'clock', width: 'half' }} context={context} powerW={3420} sampleBattery={{ percent: 76, charging: true }} />
            </div>
          </div>
          <div className="px-2.5 py-2 border-t border-slate-800 text-xs font-semibold text-white leading-snug">{t.clock.title}</div>
          <button
            type="button"
            aria-label={t.clock.title}
            onClick={onPickClock}
            className="absolute inset-0 rounded-xl cursor-pointer focus-visible:ring-2 focus-visible:ring-cyan-400/70 outline-none"
          />
        </div>
        {SHOWCASE_STYLES.map(style => {
          const [entityId, ...extraEntityIds] = SAMPLES[style]
          const name = t.showcase.styles[style]
          const fits = usable(style)
          return (
            <div
              key={style}
              data-card-style={style}
              className={`relative rounded-xl border border-slate-800 bg-slate-900/75 overflow-hidden transition ${
                fits ? 'hover:border-cyan-500/50' : 'opacity-45'
              }`}
            >
              <div inert aria-hidden="true" className="h-40 overflow-hidden pointer-events-none">
                <div className="flex" style={{ zoom: 0.5 }}>
                  <LazyShowcase
                    card={{ id: 'sample-' + style, type: 'entity', entityId, extraEntityIds, entityStyle: style, customTitle: name, width: 'half' }}
                    context={context}
                  />
                </div>
              </div>
              <div className="px-2.5 py-2 border-t border-slate-800">
                <div className="text-xs font-semibold text-white leading-snug">{name}</div>
                {!fits && <div className="text-[11px] text-slate-400">{t.showcase.noDevice}</div>}
              </div>
              <button
                type="button"
                aria-label={name}
                disabled={!fits}
                onClick={() => onPick(style)}
                className="absolute inset-0 rounded-xl cursor-pointer disabled:cursor-default focus-visible:ring-2 focus-visible:ring-cyan-400/70 outline-none"
              />
            </div>
          )
        })}
      </div>
    </section>
  )
}
