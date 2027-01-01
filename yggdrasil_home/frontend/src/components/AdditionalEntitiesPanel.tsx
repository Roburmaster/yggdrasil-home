import { Cpu, Flame, Gauge, Zap } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { useCardTitle } from './CardTitle'
import type { DiscoveredPowerEntity } from '../types/ha'
import { formatNumberNb } from '../utils/format'

interface AdditionalEntitiesPanelProps {
  entities: DiscoveredPowerEntity[]
}

export function AdditionalEntitiesPanel({ entities }: AdditionalEntitiesPanelProps) {
  const { t, locale } = useLanguage()
  const cardTitle = useCardTitle(t.additionalTitle)

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex-1">
      <div className="flex items-center gap-2.5 pr-8">
        <div className="w-8 h-8 rounded-lg bg-slate-800/90 border border-slate-700/70 flex items-center justify-center text-slate-300 shrink-0">
          <Cpu className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            {cardTitle}{' '}
            <span className="text-slate-400 font-normal">({entities.length})</span>
          </h2>
          <p className="text-xs text-slate-400 truncate">{t.additionalSub}</p>
        </div>
      </div>

      {entities.length === 0 ? (
        <div className="mt-4 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 p-4 text-xs text-slate-500">
          —
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(15rem,100%),1fr))] gap-2.5 mt-4">
          {entities.map((e) => {
            const isUnavailable = e.state === 'unavailable' || e.state === 'unknown'
            return (
              <div
                key={e.entityId}
                className="rounded-xl bg-slate-900/60 border border-slate-800/80 px-3.5 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {e.domain === 'climate' ? (
                      <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : e.unit === 'W' || e.unit === 'kW' ? (
                      <Zap className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    ) : (
                      <Gauge className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="text-xs font-medium text-slate-100 truncate">{e.name}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate mt-0.5">{e.entityId}</div>
                </div>

                <div className="text-right shrink-0">
                  {isUnavailable ? (
                    <span className="text-xs text-slate-500">{t.unavailable}</span>
                  ) : e.domain === 'climate' ? (
                    <div>
                      <div className="text-sm font-semibold text-white tabular-nums">
                        {formatNumberNb(e.numericValue, 1, locale)} °C
                      </div>
                      <div className="text-[10px] text-slate-400 uppercase">{e.state}</div>
                    </div>
                  ) : (
                    <div className="text-sm font-semibold text-white tabular-nums">
                      {e.numericValue !== null
                        ? formatNumberNb(e.numericValue, e.unit === 'W' ? 0 : 2, locale)
                        : e.state}{' '}
                      <span className="text-xs font-normal text-slate-400">{e.unit}</span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
