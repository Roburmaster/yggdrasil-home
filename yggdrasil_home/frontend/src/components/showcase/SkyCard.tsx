import { useEffect, useState } from 'react'
import {
  Cloud, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSnow, CloudSun, Droplets, Gauge, MoonStar, Sun, Wind, type LucideIcon,
} from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import { formatNumberNb } from '../../utils/format'
import { forecastKinds, skyLook, sunPosition, type ForecastPoint } from '../../utils/showcase'
import { useShowcase, type ShowcaseCardProps } from './parts'
import { SkyScene } from './SkyScene'

const ICONS: Record<string, LucideIcon> = {
  sunny: Sun, 'clear-night': MoonStar, partlycloudy: CloudSun, cloudy: Cloud, fog: CloudFog, rainy: CloudRain, pouring: CloudRain,
  snowy: CloudSnow, 'snowy-rainy': CloudSnow, hail: CloudHail, lightning: CloudLightning, 'lightning-rainy': CloudLightning,
  windy: Wind, 'windy-variant': Wind,
}
const HOURS = 24
const DAYS = 6
const W = 600
const H = 96

function useForecast(entityId: string, wanted: string) {
  const { subscribeForecast } = useShowcase()
  const [result, setResult] = useState<{ id: string; hourly: ForecastPoint[]; daily: ForecastPoint[] }>({ id: '', hourly: [], daily: [] })
  useEffect(() => {
    const stops = wanted.split(',').filter(Boolean).map(kind => subscribeForecast(entityId, kind as 'hourly' | 'daily', points =>
      setResult(old => ({ ...(old.id === entityId ? old : { hourly: [], daily: [] }), id: entityId, [kind]: points }))))
    return () => stops.forEach(stop => stop())
  }, [entityId, wanted, subscribeForecast])
  return result.id === entityId ? result : { hourly: [], daily: [] }
}

/** Weather with a living sky. Drag along the hours to see what the sky will be like. */
export function SkyCard({ entityId, title }: ShowcaseCardProps) {
  const { t, locale } = useLanguage()
  const { states, nowMs } = useShowcase()
  const entity = states[entityId]
  const a = entity?.attributes ?? {}
  const { hourly, daily } = useForecast(entityId, forecastKinds(entity).join())
  const [picked, setPicked] = useState<number | null>(null)

  const hours = hourly.filter(point => point.time > nowMs - 3600000 && point.temperature !== null).slice(0, HOURS)
  const days = daily.filter(point => point.time > nowMs - 86400000 && point.temperature !== null).slice(0, DAYS)
  const point = picked === null ? null : hours[Math.min(picked, hours.length - 1)] ?? null
  const condition = point?.condition || entity?.state
  const names: Record<string, string> = t.showcase.weather
  const nameOf = (id?: string) => (id && names[id]) || (id ?? '')
  const at = point?.time ?? nowMs
  const { elevation, across } = sunPosition(states, at, nowMs)
  const unit = String(a.temperature_unit ?? '°C')
  const num = (value: unknown, decimals = 0) => formatNumberNb(typeof value === 'number' ? Number(value.toFixed(decimals)) || 0 : null, decimals, locale)
  const windUnit = String(a.wind_speed_unit ?? '')
  const windShare = Math.min(1, (typeof a.wind_speed === 'number' ? a.wind_speed : 0) / (windUnit === 'm/s' ? 17 : 60))
  const clock = (ms: number) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(ms)

  const temps = hours.map(item => item.temperature!)
  const lowest = Math.min(...temps)
  const highest = Math.max(...temps)
  const x = (i: number) => ((i + 0.5) / hours.length) * W
  const y = (value: number) => 12 + (1 - (value - lowest) / Math.max(4, highest - lowest)) * (H - 30)
  const line = temps.map((value, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)}`).join('')
  const wettest = Math.max(1, ...hours.map(item => item.rain ?? 0))
  const wet = hours.some(item => (item.rain ?? 0) > 0)
  const coldDay = Math.min(...days.map(item => item.low ?? item.temperature!))
  const warmDay = Math.max(...days.map(item => item.temperature!))

  const scrub = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    setPicked(Math.max(0, Math.min(hours.length - 1, Math.floor(((event.clientX - box.left) / box.width) * hours.length))))
  }
  const facts: Array<[LucideIcon, string, string]> = [
    ...(typeof a.wind_speed === 'number' ? [[Wind, t.showcase.wind, `${num(a.wind_speed)} ${windUnit}`] as [LucideIcon, string, string]] : []),
    ...(typeof a.humidity === 'number' ? [[Droplets, t.showcase.humidity, `${num(a.humidity)} %`] as [LucideIcon, string, string]] : []),
    ...(typeof a.pressure === 'number' ? [[Gauge, t.showcase.pressure, `${Math.round(a.pressure)} ${String(a.pressure_unit ?? 'hPa')}`] as [LucideIcon, string, string]] : []),
  ]

  return (
    <section className="showcase glass-card rounded-2xl relative isolate overflow-hidden flex-1 flex flex-col @container min-h-80">
      <SkyScene look={skyLook(condition)} elevation={elevation} across={across} nowMs={nowMs} wind={windShare} scale={0.6} />
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg, rgba(2,6,23,0.42), rgba(2,6,23,0.08) 36%, rgba(2,6,23,0.5) 62%, rgba(2,6,23,0.78))' }} />
      <div className="relative flex-1 flex flex-col justify-between gap-5 p-4 sm:p-5 text-white [text-shadow:0_1px_8px_rgba(2,6,23,0.65)]">
        <div className="pr-9 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0" title={entityId}>
            <h3 className="text-sm font-semibold truncate">{title}</h3>
            <div className="text-6xl font-semibold tracking-tighter tabular-nums leading-none mt-2">
              {num(point ? point.temperature : a.temperature, point ? 0 : 1)}<span className="text-3xl align-top">{unit.replace('C', '').replace('F', '')}</span>
            </div>
            <p className="text-sm font-medium mt-1.5" aria-live="polite">
              {entity && entity.state !== 'unavailable' ? nameOf(condition) : t.unavailable}
              {point && <span className="text-white/85 tabular-nums"> · {clock(point.time)}</span>}
            </p>
          </div>
          {!point && facts.length > 0 && (
            <dl className="flex @lg:flex-col gap-x-4 gap-y-1.5 text-xs mt-1 tabular-nums">
              {facts.map(([Icon, name, value]) => (
                <div key={name} className="flex items-center gap-1.5">
                  <dt><Icon className="w-4 h-4 text-white/85" aria-label={name} /></dt>
                  <dd className="font-medium whitespace-nowrap">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {point && (
            <p className="text-xs font-medium tabular-nums mt-1 flex items-center gap-1.5">
              <Droplets className="w-4 h-4" />
              {[point.rain !== null && `${num(point.rain, 1)} ${String(a.precipitation_unit ?? 'mm')}`, point.chance !== null && `${num(point.chance)} %`].filter(Boolean).join(' · ') || '—'}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {hours.length > 1 && (
            <div>
              <div
                className="relative cursor-ew-resize select-none outline-none focus-visible:ring-2 ring-white/70 rounded-lg"
                style={{ touchAction: 'pan-y' }}
                role="slider" tabIndex={0} aria-label={t.showcase.nextHours}
                aria-valuemin={0} aria-valuemax={hours.length - 1} aria-valuenow={picked ?? 0}
                aria-valuetext={`${clock(hours[picked ?? 0]?.time ?? nowMs)}: ${num(temps[picked ?? 0])}°, ${nameOf(hours[picked ?? 0]?.condition)}`}
                onPointerDown={scrub} onPointerMove={scrub}
                onPointerLeave={() => setPicked(null)} onPointerCancel={() => setPicked(null)} onBlur={() => setPicked(null)}
                onKeyDown={event => {
                  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                  if (!step) return
                  event.preventDefault()
                  setPicked(old => Math.max(0, Math.min(hours.length - 1, (old ?? -1) + step)))
                }}
              >
                <div className="relative">
                <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-20 block" aria-hidden="true">
                  <defs><linearGradient id="showcase-hours" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.32" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient></defs>
                  <path d={`${line}L${x(hours.length - 1)} ${H}L${x(0)} ${H}Z`} fill="url(#showcase-hours)" />
                  <path d={line} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </svg>
                {[temps.indexOf(highest), temps.indexOf(lowest)].filter((i, n, all) => all.indexOf(i) === n && point === null).map(i => (
                  <span key={i} className="absolute text-[11px] font-semibold -translate-x-1/2 -translate-y-[135%] tabular-nums"
                    style={{ left: `${Math.min(96, Math.max(4, (x(i) / W) * 100))}%`, top: `${(y(temps[i]) / H) * 100}%` }}>{num(temps[i])}°</span>
                ))}
                {point && picked !== null && (
                  <>
                    <span className="absolute inset-y-0 w-px bg-white/60" style={{ left: `${(x(Math.min(picked, hours.length - 1)) / W) * 100}%` }} />
                    <span className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-slate-900"
                      style={{ left: `${(x(Math.min(picked, hours.length - 1)) / W) * 100}%`, top: `${(y(point.temperature!) / H) * 100}%` }} />
                  </>
                )}
                </div>
                {wet && (
                  <div className="flex items-end h-5 mt-1" title={t.showcase.rain}>
                    {hours.map(item => (
                      <span key={item.time} className="flex-1 px-px"><span className="block rounded-t-sm bg-sky-300" style={{ height: `${((item.rain ?? 0) / wettest) * 20}px` }} /></span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-between text-[11px] text-white/85 tabular-nums mt-1">
                {[0, 0.25, 0.5, 0.75, 1].map(share => <span key={share}>{clock(hours[Math.round(share * (hours.length - 1))].time)}</span>)}
              </div>
            </div>
          )}

          {days.length > 1 && (
            <div className="grid gap-x-6 gap-y-1.5 @2xl:grid-cols-2 border-t border-white/15 pt-3">
              {days.map(item => {
                const Icon = ICONS[item.condition] ?? Cloud
                const low = item.low ?? item.temperature!
                const span = Math.max(1, warmDay - coldDay)
                return (
                  <div key={item.time} className="flex items-center gap-2.5 text-xs font-medium tabular-nums">
                    <span className="w-9 capitalize">{new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(item.time)}</span>
                    <Icon className="w-4 h-4 shrink-0" aria-label={nameOf(item.condition)} />
                    <span className="w-7 text-right text-white/85">{item.low === null ? '' : `${num(item.low)}°`}</span>
                    <span className="relative flex-1 h-1.5 rounded-full bg-white/18">
                      <span className="absolute inset-y-0 min-w-1.5 rounded-full bg-white"
                        style={{ left: `${((low - coldDay) / span) * 100}%`, right: `${((warmDay - item.temperature!) / span) * 100}%` }} />
                    </span>
                    <span className="w-7">{num(item.temperature)}°</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
