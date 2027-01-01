import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, Cloud, Zap } from 'lucide-react'
import { useDeviceBattery, type BatteryLevel } from '../../hooks/useDeviceBattery'
import { useLanguage } from '../../i18n/LanguageContext'
import type { ClockItem, DashboardCardConfig } from '../../types/layout'
import { nextWeather, weatherFor } from '../../utils/clockCard'
import { formatNumberNb, parseNumericState } from '../../utils/format'
import { forecastKinds, skyLook, sunPosition } from '../../utils/showcase'
import { ClockFace } from './ClockFace'
import { Shell, Showcase, useShowcase, type ShowcaseContext } from './parts'
import { SkyScene } from './SkyScene'
import { useForecast, WEATHER_ICONS } from './weather'

interface ClockCardProps {
  card: DashboardCardConfig
  /** Power from the main meter, in watts. */
  powerW: number | null
  /** Shown instead of the battery of this device, for examples. */
  sampleBattery?: BatteryLevel
}

/** Entry point, loaded only when a view has a clock. */
export default function ClockCard({ context, ...props }: ClockCardProps & { context: ShowcaseContext }) {
  return <Showcase.Provider value={context}><Clock {...props} /></Showcase.Provider>
}

function Clock({ card, powerW, sampleBattery }: ClockCardProps) {
  const { t, locale } = useLanguage()
  const { states, nowMs } = useShowcase()
  const shows = (item: ClockItem) => !card.hiddenItems?.includes(item)
  const now = new Date(nowMs)

  const weatherId = weatherFor(states, card.weatherId)
  const weather = states[weatherId]
  const weatherKnown = Boolean(weather) && weather.state !== 'unavailable' && weather.state !== 'unknown'
  const { hourly, daily } = useForecast(weatherId, shows('forecast') ? forecastKinds(weather).join() : '')
  const next = nextWeather(hourly, daily, nowMs)
  const names: Record<string, string> = t.showcase.weather
  const degrees = (value: unknown, decimals = 0) =>
    typeof value === 'number' ? `${formatNumberNb(Number(value.toFixed(decimals)) || 0, decimals, locale)}°` : '—'
  const WeatherIcon = WEATHER_ICONS[weather?.state ?? ''] ?? Cloud
  const sky = shows('sky') && weatherKnown
  const { elevation, across } = sunPosition(states, nowMs, nowMs)

  const own = useDeviceBattery(shows('battery') && !card.batteryId && !sampleBattery)
  const sensor = card.batteryId ? states[card.batteryId] : undefined
  const sensorPercent = parseNumericState(sensor)
  const battery: BatteryLevel | null = card.batteryId
    ? sensorPercent === null ? null : { percent: Math.round(sensorPercent), charging: false }
    : sampleBattery ?? own
  const BatteryIcon = !battery ? BatteryMedium : battery.charging ? BatteryCharging
    : battery.percent <= 20 ? BatteryWarning : battery.percent <= 40 ? BatteryLow : battery.percent <= 80 ? BatteryMedium : BatteryFull
  const low = Boolean(battery && !battery.charging && battery.percent <= 20)

  const time = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const date = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const chip = 'inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl border border-white/15 bg-slate-950/45 text-sm font-semibold tabular-nums max-w-full'
  const analog = card.look === 'analog'

  const details = (
    <div className={`flex flex-col gap-3 min-w-0 ${analog ? 'items-center @lg:items-start' : 'items-center'}`}>
      {shows('date') && <p className={`first-letter:uppercase font-medium text-white/90 ${analog ? 'text-lg @lg:text-xl' : 'text-base @md:text-xl'}`}>{date}</p>}
      <div className={`flex flex-wrap gap-2 ${analog ? 'justify-center @lg:justify-start' : 'justify-center'}`}>
        {shows('weather') && weatherKnown && (
          <span className={chip}>
            <WeatherIcon className="w-4 h-4 shrink-0" />
            {degrees(weather.attributes.temperature, 1)}
            <span className="font-medium text-white/80 truncate">{names[weather.state] ?? weather.state}</span>
          </span>
        )}
        {shows('battery') && battery && (
          <span className={`${chip} ${low ? 'border-rose-400/60 text-rose-200' : ''}`} title={card.batteryId ? String(sensor?.attributes.friendly_name ?? card.batteryId) : t.clock.thisDevice}>
            <BatteryIcon className={`w-4 h-4 shrink-0 ${battery.charging ? 'text-emerald-300' : ''}`} aria-label={t.clock.items.battery} />
            {battery.percent} %
            {battery.charging && <span className="font-medium text-emerald-200">{t.clock.charging}</span>}
          </span>
        )}
        {shows('power') && powerW !== null && (
          <span className={chip}>
            <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--ygg-accent, #22d3ee)' }} aria-label={t.powerNow} />
            {formatNumberNb(powerW, 0, locale)} W
          </span>
        )}
      </div>
    </div>
  )

  return (
    <Shell
      glow="var(--ygg-accent, #22d3ee)" power={sky ? 0.2 : 0.45}
      backdrop={sky && (
        <>
          <SkyScene look={skyLook(weather.state)} elevation={elevation} across={across} nowMs={nowMs} wind={0.2} scale={0.5} />
          <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg, rgba(2,6,23,0.3), rgba(2,6,23,0.35) 50%, rgba(2,6,23,0.72))' }} />
        </>
      )}
    >
      {card.customTitle && <h3 className="text-sm font-semibold text-white truncate pr-9">{card.customTitle}</h3>}
      <div className={`flex-1 flex flex-col justify-center gap-4 py-2 text-white [text-shadow:0_1px_10px_rgba(2,6,23,0.75)] ${analog ? '@lg:flex-row @lg:items-center @lg:justify-evenly @lg:gap-8' : ''}`}>
        {analog ? (
          <div className="w-full max-w-64 aspect-square mx-auto @lg:mx-0 shrink-0"><ClockFace now={now} label={time} /></div>
        ) : (
          <div className="text-center">
            <time className="ygg-hero-num block font-semibold tracking-tighter tabular-nums leading-none text-[clamp(3.75rem,23cqw,9.5rem)]" style={{ fontVariantNumeric: 'lining-nums tabular-nums' }}>{time}</time>
            <div aria-hidden="true" className="mx-auto mt-4 h-1 w-3/5 max-w-80 rounded-full bg-white/15 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${((now.getSeconds() + 1) / 60) * 100}%`, background: 'var(--ygg-accent, #22d3ee)' }} />
            </div>
          </div>
        )}
        {details}
      </div>
      {shows('forecast') && next.points.length > 1 && (
        <ul aria-label={t.clock.items.forecast} className="grid border-t border-white/15 pt-3 text-white [text-shadow:0_1px_8px_rgba(2,6,23,0.75)]" style={{ gridTemplateColumns: `repeat(${next.points.length}, minmax(0, 1fr))` }}>
          {next.points.map(point => {
            const Icon = WEATHER_ICONS[point.condition] ?? Cloud
            return (
              <li key={point.time} className="flex flex-col items-center gap-1 text-xs tabular-nums">
                <span className="text-white/80 capitalize">
                  {new Intl.DateTimeFormat(locale, next.days ? { weekday: 'short' } : { hour: '2-digit', minute: '2-digit' }).format(point.time)}
                </span>
                <Icon className="w-5 h-5" aria-label={names[point.condition] ?? point.condition} />
                <span className="text-sm font-semibold">{degrees(point.temperature)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </Shell>
  )
}
