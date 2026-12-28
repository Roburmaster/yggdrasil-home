import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Activity, Blinds, ChevronRight, Droplets, Fan, Flame, Lightbulb, Music, Power, Thermometer, Warehouse, X, type LucideIcon,
} from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import type { HAEntityState } from '../../types/ha'
import { climateInfo } from '../../utils/climate'
import { formatNumberNb, parseNumericState } from '../../utils/format'
import { lightInfo } from '../../utils/light'
import { commonName, isNumericSensor, sensorDecimals } from '../../utils/sensors'
import { averageBrightness, coverInfo, fanInfo, mediaInfo, showcaseStyleFor } from '../../utils/showcase'
import { SENSOR_ICONS } from '../SensorCard'
import { TouchSlider } from '../TouchSlider'
import { Shell, useShowcase } from './parts'
import { SingleCard } from './SingleCard'

const domainOf = (id: string) => id.split('.')[0]

interface Tile {
  icon: LucideIcon
  status: string
  isOn: boolean
  color: string
  /** 0–1 fill of the tile. */
  level: number
  /** What a tap does. Null opens the full card. */
  tap: (() => void) | null
}

/** Everything in one room. The card takes its light from the lamps, and each tile opens the full card. */
export function RoomCard({ ids, title }: { ids: string[]; title: string }) {
  const { t, locale } = useLanguage()
  const context = useShowcase()
  const { states, nowMs, onCallService } = context
  const [opened, setOpened] = useState<string | null>(null)
  const nameOf = (id: string) => String(states[id]?.attributes.friendly_name ?? id)
  const shared = commonName(ids.map(nameOf))
  const nameInRoom = (id: string) => {
    const name = nameOf(id)
    for (const prefix of [shared, title]) {
      if (prefix && name.toLowerCase().startsWith(`${prefix.toLowerCase()} `)) {
        const rest = name.slice(prefix.length + 1)
        return rest[0].toUpperCase() + rest.slice(1)
      }
    }
    return name
  }

  const lights = ids.filter(id => domainOf(id) === 'light').map(id => ({ id, ...lightInfo(states[id]) }))
  const lit = lights.filter(light => light.isOn)
  const reachable = lights.filter(light => light.available && canControl(light.id))
  const dimmable = reachable.filter(light => light.canDim)
  const level = averageBrightness(lit.map(light => light.brightnessPct ?? 100))
  const glow = lit[0]?.css ?? '#64748b'
  const readings = ids.filter(id => isNumericSensor(states[id]))
  const devices = ids.filter(id => !readings.includes(id))
  const classOf = (id: string) => String(states[id]?.attributes.device_class ?? '')
  const thermometer = readings.find(id => classOf(id) === 'temperature')
  const heater = ids.find(id => domainOf(id) === 'climate')
  const temperature = thermometer ? parseNumericState(states[thermometer]) : heater ? climateInfo(states[heater]).measured : null
  const extra = readings.filter(id => id !== thermometer)

  const allLights = (on: boolean) => {
    for (const light of reachable) if (light.isOn !== on) onCallService('light', on ? 'turn_on' : 'turn_off', {}, light.id)
  }
  const dimAll = (value: number) => {
    for (const light of lit.length ? dimmable.filter(item => item.isOn) : dimmable) {
      onCallService('light', 'turn_on', { brightness_pct: value }, light.id)
    }
  }

  const tile = (id: string): Tile => {
    const entity = states[id] as HAEntityState | undefined
    const domain = domainOf(id)
    if (domain === 'light') {
      const light = lightInfo(entity)
      return {
        icon: Lightbulb, isOn: light.isOn, color: light.css, level: light.isOn ? (light.brightnessPct ?? 100) / 100 : 0,
        status: !light.available ? t.unavailable : !light.isOn ? t.off : light.brightnessPct === null ? t.on : `${light.brightnessPct} %`,
        tap: light.available ? () => onCallService('light', 'toggle', {}, id) : null,
      }
    }
    if (domain === 'climate') {
      const climate = climateInfo(entity)
      const heating = climate.action === 'heating' || climate.action === 'preheating'
      return {
        icon: Flame, isOn: climate.isOn, color: heating ? '#fb923c' : '#94a3b8', level: heating ? 1 : 0, tap: null,
        status: !climate.available ? t.unavailable : !climate.isOn ? t.off
          : climate.target === null ? (t.climate.states as Record<string, string>)[climate.mode] ?? climate.mode
            : t.showcase.setTo(`${formatNumberNb(climate.target, 1, locale)}°`),
      }
    }
    if (domain === 'cover') {
      const cover = coverInfo(entity)
      const open = cover.position ?? 0
      return {
        icon: cover.look === 'door' ? Warehouse : Blinds, isOn: open > 0, color: '#7dd3fc', level: open / 100,
        status: !cover.available ? t.unavailable : cover.moving ? (cover.moving > 0 ? t.showcase.opening : t.showcase.closing)
          : open === 0 ? t.showcase.closed : cover.hasPosition && open < 100 ? t.showcase.openPct(open) : t.showcase.open,
        // Doors and gates must not start with a single tap.
        tap: cover.look === 'door' || !cover.available ? null : () => onCallService('cover', open > 0 ? 'close_cover' : 'open_cover', {}, id),
      }
    }
    if (domain === 'media_player') {
      const media = mediaInfo(entity, nowMs)
      return {
        icon: Music, isOn: media.playing, color: '#c4b5fd', level: media.playing ? 1 : 0,
        status: !media.available ? t.unavailable : media.playing ? media.title ?? t.showcase.playing : media.isOn ? t.showcase.paused : t.off,
        tap: media.isOn && media.canPlay ? () => onCallService('media_player', media.playing ? 'media_pause' : 'media_play', {}, id) : null,
      }
    }
    const isOn = entity?.state === 'on'
    const available = isOn || entity?.state === 'off'
    const fan = domain === 'fan' ? fanInfo(entity) : null
    return {
      icon: domain === 'fan' ? Fan : domain === 'humidifier' ? Droplets : Power, isOn, color: fan ? '#22d3ee' : '#34d399',
      level: isOn ? (fan?.percentage ?? 100) / 100 : 0,
      status: !available ? t.unavailable : !isOn ? t.off : fan?.percentage ? `${Math.round(fan.percentage)} %` : t.on,
      tap: available ? () => onCallService(domain, 'toggle', {}, id) : null,
    }
  }

  return (
    <Shell glow={glow} power={level === null ? 0 : 0.35 + level / 160}>
      <div className="flex items-start gap-3 pr-9">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-white truncate leading-tight">{title}</h3>
          <p className="text-xs text-slate-300 mt-1">
            {lights.length ? (lit.length ? t.showcase.lightsOn(lit.length, lights.length) : t.showcase.lightsOff) : t.showcase.devices(devices.length)}
          </p>
        </div>
        {temperature !== null && (
          <button type="button" disabled={!thermometer && !heater} onClick={() => setOpened(thermometer ?? heater ?? null)}
            className="flex items-center gap-1 text-4xl font-semibold text-white tabular-nums tracking-tight leading-none cursor-pointer" aria-label={`${t.climate.measured}: ${formatNumberNb(temperature, 1, locale)}°`}>
            <Thermometer className="w-5 h-5 text-slate-400" />{formatNumberNb(temperature, 1, locale)}°
          </button>
        )}
      </div>

      {extra.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {extra.map(id => {
            const Icon = SENSOR_ICONS[classOf(id)] ?? Activity
            const unit = String(states[id]?.attributes.unit_of_measurement ?? '')
            return (
              <button key={id} type="button" title={nameOf(id)} onClick={() => setOpened(id)}
                className="showcase-panel min-h-9 rounded-full px-3 flex items-center gap-1.5 text-xs font-medium text-slate-100 tabular-nums hover:border-white/25 cursor-pointer">
                <Icon className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
                <span className="sr-only">{nameInRoom(id)}</span>
                {formatNumberNb(parseNumericState(states[id]), sensorDecimals(states[id]?.state ?? '', unit), locale)} {unit}
              </button>
            )
          })}
        </div>
      )}

      {lights.length > 0 && (
        <div className="flex items-center gap-2">
          <button type="button" aria-label={lit.length ? t.showcase.allOff : t.showcase.allOn} disabled={!reachable.length} onClick={() => allLights(!lit.length)}
            className={`w-12 h-12 shrink-0 rounded-xl border flex items-center justify-center transition active:scale-95 cursor-pointer disabled:opacity-40 ${lit.length ? 'text-slate-950 border-transparent' : 'bg-slate-950/50 border-white/10 text-slate-300'}`}
            style={lit.length ? { background: glow, boxShadow: `0 0 24px -4px ${glow}` } : undefined}>
            <Lightbulb className="w-5 h-5" />
          </button>
          {dimmable.length > 0 && (
            <div className="flex-1 min-w-0">
              <TouchSlider label={`${title}: ${t.light.brightness}`} value={level ?? 0} min={0} max={100} track="rgb(2 6 23 / 0.6)"
                fill={level === null ? 'transparent' : `linear-gradient(90deg, color-mix(in srgb, ${glow} 30%, #0f172a), ${glow})`}
                format={value => `${value} %`} onCommit={value => (value ? dimAll(value) : allLights(false))} />
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 @xl:grid-cols-3 @4xl:grid-cols-4 gap-2">
        {devices.map(id => {
          const { icon: Icon, status, isOn, color, level: fill, tap } = tile(id)
          const full = showcaseStyleFor(id, states[id]) !== null
          const allowed = canControl(id)
          const act = tap && allowed ? tap : full ? () => setOpened(id) : null
          return (
            <div key={id} className="relative rounded-2xl overflow-hidden border transition-colors duration-500 flex"
              style={{ borderColor: isOn ? `color-mix(in srgb, ${color} 42%, transparent)` : 'rgba(255,255,255,0.07)', background: 'rgba(2,6,23,0.48)' }}>
              <span aria-hidden="true" className="absolute inset-y-0 left-0 transition-[width] duration-500"
                style={{ width: `${fill * 100}%`, background: `linear-gradient(90deg, color-mix(in srgb, ${color} 13%, transparent), color-mix(in srgb, ${color} 34%, transparent))` }} />
              <button type="button" disabled={!act} aria-pressed={tap ? isOn : undefined} onClick={act ?? undefined}
                className="relative flex-1 min-w-0 min-h-20 p-3 text-left flex flex-col justify-between gap-2 cursor-pointer disabled:cursor-default active:scale-[0.98] transition-transform">
                <Icon className="w-5 h-5" style={{ color: isOn ? `color-mix(in srgb, ${color} 80%, white)` : '#64748b' }} />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-white truncate" title={nameOf(id)}>{nameInRoom(id)}</span>
                  <span className="block text-xs text-slate-300 truncate tabular-nums">{status}</span>
                </span>
              </button>
              {full && (
                <button type="button" aria-label={t.showcase.openCard(nameInRoom(id))} onClick={() => setOpened(id)}
                  className="absolute right-0 top-0 w-11 h-11 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer">
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {opened && <Sheet label={nameOf(opened)} onClose={() => setOpened(null)}><SingleCard entityId={opened} title={nameOf(opened)} /></Sheet>}
    </Shell>
  )
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useLanguage()
  const close = useRef<HTMLButtonElement>(null)
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    close.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') latest.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); before?.focus() }
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={event => event.stopPropagation()}
        className="showcase-rise relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-2xl flex flex-col">
        <button ref={close} type="button" aria-label={t.close} onClick={onClose}
          className="absolute top-2 right-2 z-10 w-10 h-10 rounded-xl bg-slate-900/80 border border-slate-600/60 text-slate-200 flex items-center justify-center cursor-pointer">
          <X className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>,
    document.body
  )
}
