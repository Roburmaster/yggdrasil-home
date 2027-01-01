import { Fan, Gauge, Power, Workflow } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import { formatNumberNb, parseNumericState, secondsSince } from '../utils/format'
import { MeterCard } from './MeterCard'
import { ClimateCard } from './ClimateCard'
import { CompactLightButton } from './CompactLightButton'
import { DeviceCardHeader } from './DeviceCardHeader'
import { LightCard } from './LightCard'
import { PowerThrottleCard } from './PowerThrottleCard'
import { SensorCard, type LoadSensorHistory } from './SensorCard'
import { isNumericSensor } from '../utils/sensors'
import { canControl } from '../services/serverSync'
import { isShowcase } from '../utils/showcase'
import { LazyShowcase } from './LazyShowcase'
import type { ShowcaseContext } from './showcase/parts'

interface CustomEntityCardProps {
  card: DashboardCardConfig
  states: Record<string, HAEntityState>
  showcase: ShowcaseContext
  loadHistory: LoadSensorHistory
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
  states,
  showcase,
  loadHistory,
  nowMs,
  serviceBusy,
  onCallService,
}: CustomEntityCardProps) {
  const { t, locale } = useLanguage()
  const entityId = card.entityId ?? ''
  const entity = states[entityId] as HAEntityState | undefined
  const domain = entityId.split('.')[0] ?? ''
  const title = card.customTitle || String(entity?.attributes.friendly_name ?? entityId)
  const unit = String(entity?.attributes.unit_of_measurement ?? '')
  const numericVal = parseNumericState(entity)
  const ageSec = secondsSince(entity?.last_updated, nowMs)
  const style = card.entityStyle ?? 'stat'

  // Kompakt lys-knapp (klikk = av/på, hold = åpne detaljkort i senter av skjermen)
  if (domain === 'light' && card.compactButton && (style === 'toggle' || style === 'aura')) {
    return (
      <CompactLightButton
        card={card}
        title={title}
        entityId={entityId}
        entity={entity}
        showcase={showcase}
        busy={serviceBusy === entityId}
        onCallService={onCallService}
      />
    )
  }

  if (isShowcase(style)) return <LazyShowcase card={card} context={showcase} />

  // Stil 1: Buemåler for numerisk sensor
  if (style === 'gauge' || style === 'core') {
    const maxVal = card.gaugeMax ?? (unit === 'W' ? 3000 : unit === '°C' ? 40 : unit === '%' ? 100 : 10)
    return (
      <MeterCard
        core={style === 'core'}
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

  // Stil 1b: Horisontal throttle-bar for numerisk sensor
  if (style === 'throttle') {
    const maxVal = card.gaugeMax ?? (unit === 'W' ? 3000 : unit === 'kW' ? 8 : unit === '°C' ? 40 : unit === '%' ? 100 : 10)
    return (
      <PowerThrottleCard
        title={title}
        subtitle={entityId}
        value={numericVal}
        displayValue={formatNumberNb(numericVal, unit === 'W' || unit === '%' ? 0 : 1, locale)}
        unit={unit}
        min={0}
        max={maxVal}
        locale={locale}
        footer={
          <div className="flex items-center justify-between gap-2 text-slate-400">
            <span className="truncate">{entityId}</span>
            {ageSec !== null && <span className="tabular-nums shrink-0">{t.updatedAgo(ageSec)}</span>}
          </div>
        }
      />
    )
  }

  // Stil 2: Termostat (climate.*)
  if (style === 'climate' && domain === 'climate') {
    return (
      <ClimateCard
        title={title}
        entityId={entityId}
        entity={entity}
        busy={serviceBusy === entityId}
        onCallService={onCallService}
      />
    )
  }

  // Stil 3: Bryter / Toggle (switch, light, input_boolean, fan)
  if (style === 'toggle' && domain === 'light') {
    return (
      <LightCard
        title={title}
        entityId={entityId}
        entity={entity}
        busy={serviceBusy === entityId}
        onCallService={onCallService}
      />
    )
  }
  if (style === 'toggle') {
    const isOn = entity?.state === 'on'
    return (
      <section className="glass-card rounded-2xl p-4 sm:p-5 flex-1 flex flex-col">
        <DeviceCardHeader
          icon={domain === 'fan' ? Fan : domain === 'automation' ? Workflow : Power}
          title={title}
          status={
            isOn ? t.on
              : entity?.state === 'off' ? t.off
                : !entity || entity.state === 'unavailable' ? t.unavailable : entity.state
          }
          entityId={entityId}
          isOn={isOn}
          color="#34d399"
          disabled={!entity || entity.state === 'unavailable' || serviceBusy === entityId || !canControl(entityId)}
          onToggle={() => onCallService(domain || 'homeassistant', 'toggle', {}, entityId)}
        />
      </section>
    )
  }

  // Stil 4 (Standard): Én eller flere målinger med graf
  if (isNumericSensor(entity) || card.extraEntityIds?.length) {
    return <SensorCard card={card} states={states} nowMs={nowMs} loadHistory={loadHistory} />
  }

  // Tekstverdier og entiteter uten tall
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
