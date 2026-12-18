import { CheckCircle2, LayoutGrid, Play, Settings, Sparkles, Wand2 } from 'lucide-react'
import { HA_ENTITIES } from '../config/haEntities'
import { useLanguage } from '../i18n/LanguageContext'
import type { ConnectionMode, HAEntityState } from '../types/ha'

interface WelcomeSetupViewProps {
  states: Record<string, HAEntityState>
  connectionMode: ConnectionMode
  haConnected: boolean
  onStartClean: () => void
  onStartAutoFromHa: () => void
  onStartDemo: () => void
  onOpenHaSettings: () => void
}

const PRIMARY_IDS = Object.values(HA_ENTITIES)

export function WelcomeSetupView({
  states,
  connectionMode,
  haConnected,
  onStartClean,
  onStartAutoFromHa,
  onStartDemo,
  onOpenHaSettings,
}: WelcomeSetupViewProps) {
  const { t } = useLanguage()

  const liveEntityCount = connectionMode === 'live' && haConnected ? Object.keys(states).length : 0
  const matchedEnergyCount =
    connectionMode === 'live' && haConnected
      ? PRIMARY_IDS.filter((id) => Boolean(states[id])).length
      : 0

  return (
    <div className="glass-card rounded-3xl p-6 sm:p-10 max-w-4xl mx-auto my-4 relative overflow-hidden">
      <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />

      <div className="relative flex flex-col items-center text-center gap-3 mb-8">
        <div className="w-16 h-16 rounded-2xl bg-slate-900/90 border border-cyan-400/35 flex items-center justify-center shadow-xl overflow-hidden">
          <img src="./icon.svg" alt="Yggdrasil Home" className="w-14 h-14 object-contain" />
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">{t.welcomeTitle}</h2>
        <p className="text-sm text-slate-400 max-w-xl">{t.welcomeSub}</p>

        {/* Live HA status-pill */}
        <div className="mt-1">
          {liveEntityCount > 0 ? (
            <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t.welcomeHaDetected(liveEntityCount)}</span>
              {matchedEnergyCount > 0 && (
                <span className="text-cyan-300 font-semibold">
                  · {t.welcomeEvaFound(matchedEnergyCount)}
                </span>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenHaSettings}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 transition cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t.welcomeNoHaYet}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3 klare oppstartsvalg */}
      <div className="relative grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Start helt rent */}
        <button
          type="button"
          onClick={onStartClean}
          className="group rounded-2xl p-5 bg-slate-900/75 hover:bg-slate-800/80 border border-cyan-500/35 hover:border-cyan-400/70 text-left flex flex-col justify-between gap-4 transition cursor-pointer shadow-lg"
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 flex items-center justify-center">
                <LayoutGrid className="w-5 h-5" />
              </div>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-cyan-500/20 border border-cyan-500/40 text-cyan-200">
                {t.welcomeCleanBadge}
              </span>
            </div>
            <div>
              <h3 className="text-base font-bold text-white group-hover:text-cyan-200 transition">
                {t.welcomeCleanTitle}
              </h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{t.welcomeCleanDesc}</p>
            </div>
          </div>
          <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1">
            <span>→ {t.welcomeCleanTitle}</span>
          </div>
        </button>

        {/* 2. Smart auto-oppsett fra tilkoblet HA */}
        <button
          type="button"
          disabled={liveEntityCount === 0}
          onClick={onStartAutoFromHa}
          className="group rounded-2xl p-5 bg-slate-900/75 hover:bg-slate-800/80 border border-emerald-500/30 hover:border-emerald-400/65 text-left flex flex-col justify-between gap-4 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-lg"
        >
          <div className="flex flex-col gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 flex items-center justify-center">
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white group-hover:text-emerald-200 transition">
                {t.welcomeAutoTitle}
              </h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{t.welcomeAutoDesc}</p>
            </div>
          </div>
          <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1">
            <span>→ {t.welcomeAutoTitle}</span>
          </div>
        </button>

        {/* 3. Demo-modus */}
        <button
          type="button"
          onClick={onStartDemo}
          className="group rounded-2xl p-5 bg-slate-900/75 hover:bg-slate-800/80 border border-amber-500/30 hover:border-amber-400/65 text-left flex flex-col justify-between gap-4 transition cursor-pointer shadow-lg"
        >
          <div className="flex flex-col gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white group-hover:text-amber-200 transition">
                {t.welcomeDemoTitle}
              </h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{t.welcomeDemoDesc}</p>
            </div>
          </div>
          <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
            <Play className="w-3.5 h-3.5" />
            <span>{t.welcomeDemoTitle}</span>
          </div>
        </button>
      </div>
    </div>
  )
}
