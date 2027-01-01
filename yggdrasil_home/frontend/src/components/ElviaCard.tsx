import { CAPACITY_TIERS } from '../config/haEntities'
import { NO_LIMIT_SCALE_KW, usePowerGoals } from '../config/powerLimit'
import { AuditPanel, type LoadHours } from './AuditPanel'
import { Award, TrendingUp } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { useCardTitle } from './CardTitle'
import type { ElviaMonthlySummary } from '../types/ha'
import { formatNumberNb } from '../utils/format'

interface ElviaCardProps {
  load: LoadHours
  summary: ElviaMonthlySummary
}

export function ElviaCard({ summary, load }: ElviaCardProps) {
  const { t, locale } = useLanguage()
  const cardTitle = useCardTitle(t.elviaTitle)
  const goals = usePowerGoals()
  const scaleKw = goals?.scaleKw ?? NO_LIMIT_SCALE_KW
  const goal = goals && formatNumberNb(goals.targetKwh, 1, locale)
  const isOverGoal = goals !== null && summary.averageKw !== null && summary.averageKw > goals.targetKwh
  // A tier is fine when it ends at or below the chosen limit.
  const tierOver = goals !== null && (CAPACITY_TIERS.find(({ tier }) => tier === summary.tier)?.maxKw ?? 0) > goals.limitKw
  const progressPct =
    summary.averageKw !== null ? Math.min(100, Math.max(0, (summary.averageKw / scaleKw) * 100)) : 0
  const limitPct = goals && (goals.targetKwh / scaleKw) * 100

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-4 flex-1">
      <div className="flex items-start justify-between gap-2 pr-8">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              isOverGoal
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}
          >
            {isOverGoal ? <TrendingUp className="w-5 h-5" /> : <Award className="w-5 h-5" />}
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{cardTitle}</h2>
            <p className="text-xs text-slate-400">{t.elviaSub}</p>
          </div>
        </div>

        {summary.tier !== null && (
          <span
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap ${
              !tierOver
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            {t.tierPrefix} {summary.tier}
          </span>
        )}
      </div>

      {summary.averageKw === null ? (
        <div className="rounded-xl bg-slate-900/55 border border-dashed border-slate-800 p-4 text-xs text-slate-400 leading-relaxed">
          {t.noMonthlyStats}
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">{t.calcPowerBase}</div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-3xl font-bold text-white tabular-nums">
                  {formatNumberNb(summary.averageKw, 3, locale)}
                </span>
                <span className="text-sm font-semibold text-slate-400">kW</span>
              </div>
            </div>

            <div className="text-right">
              {summary.price2027Nok !== null ? (
                <>
                  <div className="text-[11px] text-slate-400">{t.price2027}</div>
                  <div className="text-sm font-semibold text-slate-100 tabular-nums">
                    {summary.price2027Nok} {t.perMonth}
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400">{summary.peaks.length < 3 ? t.audit.provisional : summary.tier === null ? t.audit.limit : goal && t.goalLabel(goal)}</div>
              )}
              {summary.targetMarginKw !== null && (
                <div
                  className={`text-[11px] font-medium tabular-nums mt-0.5 ${
                    summary.targetMarginKw >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {summary.targetMarginKw >= 0
                    ? t.underTier2Limit(formatNumberNb(summary.targetMarginKw, 2, locale))
                    : t.overTier2Limit(formatNumberNb(Math.abs(summary.targetMarginKw), 2, locale))}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="relative h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isOverGoal
                    ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                    : 'bg-gradient-to-r from-cyan-400 to-emerald-400'
                }`}
                style={{ width: `${progressPct}%` }}
              />
              {limitPct !== null && <div className="absolute top-0 bottom-0 w-0.5 bg-white/80" style={{ left: `${limitPct}%` }} />}
            </div>
            <div className="flex justify-between text-[10px] text-slate-500 mt-1 tabular-nums">
              <span>0 kW</span>
              <span className="text-slate-300 font-medium">{goal && t.goalLabel(goal)}</span>
              <span>{scaleKw} kW</span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            {summary.peaks.map((peak, idx) => (
              <div
                key={`${peak.dateKey}-${peak.startMs}`}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/60 border border-slate-800/80 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-slate-800 text-slate-300 font-semibold flex items-center justify-center text-[11px] tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="text-slate-200 font-medium">{peak.dateLabel}</span>
                  <span className="text-slate-400 tabular-nums">{peak.hourLabel}</span>
                  {peak.isCurrentHour && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                      {t.nowTag}
                    </span>
                  )}
                </div>
                <span
                  className={`font-semibold tabular-nums ${
                    goals && peak.kwh > goals.targetKwh ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {formatNumberNb(peak.kwh, 2, locale)} kWh
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-800/60">
            <span>
              {summary.source === 'demo'
                ? t.elviaDemoFooter
                : summary.source === 'hybrid_engine'
                  ? t.elviaHybridFooter(summary.distinctDaysWithData)
                  : t.elviaHaFooter(summary.distinctDaysWithData)}
            </span>
            {goals && summary.daysAboveLimit !== null && (
              <span className="tabular-nums">
                {t.daysAboveLimit(summary.daysAboveLimit, formatNumberNb(goals.limitKw, Number.isInteger(goals.limitKw) ? 0 : 1, locale))}
              </span>
            )}
          </div>
        </>
      )}
      <AuditPanel load={load} />
    </section>
  )
}
