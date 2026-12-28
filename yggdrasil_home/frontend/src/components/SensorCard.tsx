import { useEffect, useMemo, useState } from 'react'
import {
  Activity, Battery, CloudRain, Droplets, Gauge, Sun, Thermometer, TrendingDown, TrendingUp, Wind, Zap, type LucideIcon,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState, HistoryPoint } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import { formatNumberNb, parseNumericState, secondsSince } from '../utils/format'
import {
  cardEntityIds, DEFAULT_GRAPH_HOURS, GRAPH_HOURS, sensorColors, sensorDecimals, sensorLabels, suggestedTitle, valueAt, withLive,
} from '../utils/sensors'
import { SensorChart, Sparkline, type SensorSeries } from './SensorChart'

export type LoadSensorHistory = (entityIds: string[], hours: number) => Promise<Record<string, HistoryPoint[]>>

export const SENSOR_ICONS: Record<string, LucideIcon> = {
  temperature: Thermometer, humidity: Droplets, moisture: Droplets, pressure: Gauge, atmospheric_pressure: Gauge,
  illuminance: Sun, power: Zap, energy: Zap, current: Zap, voltage: Zap, battery: Battery,
  wind_speed: Wind, precipitation: CloudRain, precipitation_intensity: CloudRain,
}
const REFRESH_MS = 5 * 60 * 1000
const TREND_HOURS = 3

export function useSensorHistory(ids: string[], hours: number, enabled: boolean, load: LoadSensorHistory) {
  const key = ids.join()
  const [result, setResult] = useState<{ key: string; hours: number; data: Record<string, HistoryPoint[]> } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let stale = false
    const refresh = () => {
      if (document.hidden) return
      load(key.split(','), hours).then(
        data => { if (!stale) { setResult({ key, hours, data }); setFailed(false) } },
        () => { if (!stale) setFailed(true) },
      )
    }
    refresh()
    const timer = window.setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      stale = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key, hours, enabled, load])
  // Keep the previous period on screen while a new one loads, but never another sensor's data.
  const current = result?.key === key ? result : null
  return { data: current?.data ?? null, hours: current?.hours ?? hours, failed }
}

interface SensorCardProps {
  card: DashboardCardConfig
  states: Record<string, HAEntityState>
  nowMs: number
  loadHistory: LoadSensorHistory
}

/** One or more measurements with trend and graph. */
export function SensorCard({ card, states, nowMs, loadHistory }: SensorCardProps) {
  const { t, locale } = useLanguage()
  const ids = cardEntityIds(card)
  const graph = card.graph ?? 'large'
  const [period, setPeriod] = useState<number | null>(null)
  const configured = card.graphHours ?? DEFAULT_GRAPH_HOURS
  const history = useSensorHistory(ids, period ?? configured, graph !== 'none', loadHistory)

  // The clock ticks every second; the graph only needs to move once a minute.
  const to = Math.floor(nowMs / 60000) * 60000 + 60000
  const from = to - history.hours * 3600 * 1000

  const entities = ids.map(id => states[id])
  const series = useMemo<SensorSeries[]>(() => {
    const known = entities.map((entity, i): HAEntityState =>
      entity ?? { entity_id: ids[i], state: 'unavailable', attributes: {}, last_changed: '', last_updated: '' })
    const labels = sensorLabels(known, t.sensor.classes)
    const colors = sensorColors(entities)
    return known.map((entity, i) => {
      const unit = String(entity.attributes.unit_of_measurement ?? '')
      return {
        id: entity.entity_id, label: labels[i], unit, color: colors[i],
        decimals: sensorDecimals(entity.state, unit),
        points: withLive(history.data?.[entity.entity_id] ?? [], entities[i], to),
      }
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...entities, ids.join(), history.data, to, t])

  const title = card.customTitle || suggestedTitle(ids, states, null)
  const ages = entities.flatMap(entity => secondsSince(entity?.last_updated, nowMs) ?? [])
  const single = ids.length === 1
  const HeadIcon = single ? SENSOR_ICONS[String(entities[0]?.attributes.device_class)] ?? Activity : Activity

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex-1 flex flex-col gap-4">
      <div className="flex items-center gap-3 pr-9">
        <div
          className="w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0"
          style={{
            color: `color-mix(in srgb, ${series[0].color} 75%, white)`,
            borderColor: `color-mix(in srgb, ${series[0].color} 45%, transparent)`,
            background: `color-mix(in srgb, ${series[0].color} 18%, transparent)`,
          }}
        >
          <HeadIcon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1" title={ids.join('\n')}>
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">
            {ages.length ? t.updatedAgo(Math.min(...ages)) : t.unavailable}
          </p>
        </div>
      </div>

      <div
        className="grid gap-2.5"
        style={{ gridTemplateColumns: single ? '1fr' : 'repeat(auto-fit, minmax(min(8.5rem, 100%), 1fr))' }}
      >
        {series.map((item, i) => {
          const entity = entities[i]
          const value = parseNumericState(entity)
          const Icon = SENSOR_ICONS[String(entity?.attributes.device_class)] ?? Activity
          const before = history.data ? valueAt(item.points, nowMs - TREND_HOURS * 3600 * 1000) : null
          const change = value !== null && before !== null ? value - before : null
          const changeText = change === null ? '' : formatNumberNb(Math.abs(change), item.decimals, locale)
          const changed = /[1-9]/.test(changeText)
          return (
            <div
              key={item.id}
              title={item.id}
              className={single ? '' : 'rounded-xl bg-slate-900/55 border border-slate-800/80 px-3 pt-2.5 pb-2 min-w-0 overflow-hidden'}
            >
              {!single && (
                <div className="flex items-center gap-1.5 text-xs text-slate-300 mb-1">
                  <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: item.color }} />
                  <span className="truncate">{item.label}</span>
                </div>
              )}
              <div className={`flex flex-wrap items-baseline gap-x-3 ${single ? '' : 'flex-col gap-y-0.5'}`}>
                <span className="whitespace-nowrap">
                  <span className={`font-bold text-white tabular-nums ${single ? 'text-4xl' : 'text-2xl'}`}>
                    {value === null ? '—' : formatNumberNb(value, item.decimals, locale)}
                  </span>
                  {item.unit && <span className="text-sm font-medium text-slate-400 ml-1">{item.unit}</span>}
                </span>
                {graph !== 'none' && (
                  <span className="text-[11px] text-slate-400 tabular-nums flex items-center gap-1 min-h-4">
                    {value === null ? t.unavailable : change !== null && (changed ? (
                      <>
                        {change > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {`${change > 0 ? '+' : '−'}${changeText} ${t.sensor.lastHours(TREND_HOURS)}`}
                      </>
                    ) : t.sensor.stable(TREND_HOURS))}
                  </span>
                )}
              </div>
              {graph === 'small' && history.data && (
                <div className={single ? 'mt-3' : 'mt-1.5 -mx-3 -mb-2'}><Sparkline series={item} from={from} to={to} /></div>
              )}
            </div>
          )
        })}
      </div>

      {graph !== 'none' && !history.data && (
        <p className="text-xs text-slate-500 py-3">{history.failed ? t.sensor.noHistory : t.sensor.loading}</p>
      )}
      {graph === 'large' && history.data && (
        <div className="flex-1 flex flex-col gap-3">
          <SensorChart series={series} from={from} to={to} />
          <div className="flex rounded-xl bg-slate-900/70 border border-slate-800 p-0.5" role="group" aria-label={t.sensor.period}>
            {GRAPH_HOURS.map(hours => {
              const active = (period ?? configured) === hours
              return (
                <button
                  key={hours}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(hours)}
                  className={`flex-1 min-h-9 rounded-lg text-xs font-medium cursor-pointer transition ${
                    active ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.sensor.hours(hours)}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {graph === 'small' && <p className="text-[11px] text-slate-500 -mt-2">{t.sensor.lastPeriod(t.sensor.hours(configured))}</p>}
    </section>
  )
}
