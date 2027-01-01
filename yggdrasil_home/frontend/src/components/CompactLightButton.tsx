import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lightbulb, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { canControl } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'
import type { DashboardCardConfig } from '../types/layout'
import { lightInfo } from '../utils/light'
import { LONG_PRESS_MS, useLongPress } from '../hooks/useLongPress'
import { LazyShowcase } from './LazyShowcase'
import { LightCard } from './LightCard'
import type { ShowcaseContext } from './showcase/parts'

type DetailView = 'wheel' | 'sliders'

interface CompactLightButtonProps {
  card: DashboardCardConfig
  title: string
  entityId: string
  entity?: HAEntityState
  showcase: ShowcaseContext
  busy: boolean
  preview?: boolean
  onCallService: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId: string
  ) => void
}

/**
 * Compact on/off light button with long-press radial progress ring.
 * - Short tap/click toggles the light on/off immediately.
 * - Long press (hold ~420 ms), right-click, or the detail icon opens a centered
 *   floating light studio overlay above all other cards (color wheel, brightness ring,
 *   moods, Kelvin, RGB swatches, and effects).
 */
export function CompactLightButton({
  card,
  title,
  entityId,
  entity,
  showcase,
  busy,
  preview = false,
  onCallService,
}: CompactLightButtonProps) {
  const { t } = useLanguage()
  const light = lightInfo(entity)
  const locked = !light.available || !canControl(entityId)
  const [overlayOpen, setOverlayOpen] = useState(false)
  const [detailView, setDetailView] = useState<DetailView>(() =>
    card.entityStyle === 'aura' || light.canColor || light.canTemp || light.canDim ? 'wheel' : 'sliders'
  )

  const handleTap = useCallback(() => {
    if (preview || locked || busy) return
    onCallService('light', 'toggle', {}, entityId)
  }, [preview, locked, busy, onCallService, entityId])

  const handleOpenDetails = useCallback(() => {
    if (preview) return
    setOverlayOpen(true)
  }, [preview])

  const { holding, handlers } = useLongPress({
    onTap: handleTap,
    onLongPress: handleOpenDetails,
    disabledTap: preview || locked || busy,
    disabledLongPress: preview,
  })

  useEffect(() => {
    if (!overlayOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverlayOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlayOpen])

  const level = light.brightnessPct ?? (light.isOn ? 100 : 0)
  const statusText = !light.available
    ? t.unavailable
    : !light.isOn
      ? t.off
      : [
          t.on,
          light.brightnessPct !== null && `${light.brightnessPct} %`,
          !light.showsColor && light.kelvin !== null && `${Math.round(light.kelvin)} K`,
          light.effect,
        ]
          .filter(Boolean)
          .join(' · ')

  const orbGlow = light.isOn
    ? `0 0 ${14 + Math.round(level * 0.28)}px color-mix(in srgb, ${light.css} 65%, transparent), inset 0 1px 0 rgba(255,255,255,0.45)`
    : 'inset 0 1px 0 rgba(255,255,255,0.06)'

  const overlay = overlayOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} — ${t.light.detailsTitle}`}
          className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4 ygg-overlay-fade"
          onClick={() => setOverlayOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl relative flex flex-col gap-3 ygg-overlay-pop"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Flytende topplinje med stilveksler (Fargehjul / Slidere) og lukkeknapp */}
            <div className="glass-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0 border border-white/30"
                  style={{
                    backgroundColor: light.isOn ? light.css : '#475569',
                    boxShadow: light.isOn ? `0 0 10px ${light.css}` : undefined,
                  }}
                />
                <span className="text-xs font-semibold text-slate-200 truncate">{t.light.detailsTitle}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(light.canDim || light.canTemp || light.canColor) && (
                  <div
                    role="group"
                    aria-label={t.light.controlMode}
                    className="flex items-center p-0.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] font-semibold"
                  >
                    <button
                      type="button"
                      aria-pressed={detailView === 'wheel'}
                      onClick={() => setDetailView('wheel')}
                      className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
                        detailView === 'wheel'
                          ? 'ygg-accent-pill border'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t.light.viewWheel}</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={detailView === 'sliders'}
                      onClick={() => setDetailView('sliders')}
                      className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
                        detailView === 'sliders'
                          ? 'ygg-accent-pill border'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>{t.light.viewSliders}</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setOverlayOpen(false)}
                  aria-label={t.light.closeDetails}
                  className="w-8 h-8 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/70 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Full detaljstyring: Fargehjul + lysring (AuraCard) eller presise slidere + fargeprøver (LightCard) */}
            {detailView === 'wheel' ? (
              <LazyShowcase
                card={{ ...card, entityStyle: 'aura', compactButton: false }}
                context={showcase}
              />
            ) : (
              <LightCard
                title={title}
                entityId={entityId}
                entity={entity}
                busy={busy}
                onCallService={onCallService}
              />
            )}
          </div>
        </div>,
        document.body
      )
    : null

  return (
    <>
      <section
        data-compact-light-button="true"
        data-holding={holding ? 'true' : 'false'}
        className={`glass-card rounded-2xl relative overflow-hidden transition-all duration-300 select-none ${
          holding ? 'scale-[0.985]' : ''
        }`}
        style={{
          borderColor: light.isOn
            ? `color-mix(in srgb, ${light.css} 36%, rgba(148, 163, 184, 0.14))`
            : undefined,
        }}
      >
        {/* Subtil fargeglød bak knappen når lyset er på */}
        {light.isOn && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              opacity: 0.22 + (level / 100) * 0.3,
              background: `radial-gradient(ellipse 60% 85% at 14% 50%, color-mix(in srgb, ${light.css} 45%, transparent), transparent 72%)`,
            }}
          />
        )}

        <div className="relative flex items-center gap-3.5 p-4 pr-11">
          {/* Hoved-trykkflate: kort klikk = av/på, hold = åpne senter-overlay */}
          <div
            role="button"
            tabIndex={preview ? -1 : 0}
            aria-pressed={light.isOn}
            aria-label={`${title}: ${statusText}. ${t.light.holdHint}`}
            aria-disabled={locked || busy}
            className={`flex-1 min-w-0 flex items-center gap-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-xl ${
              preview ? 'cursor-default' : locked ? 'opacity-65 cursor-pointer' : 'cursor-pointer'
            }`}
            style={{ touchAction: 'pan-y' }}
            {...handlers}
          >
            {/* Lysende lampe-kule med animert long-press fremdriftsring */}
            <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
              {holding && (
                <svg
                  viewBox="0 0 60 60"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
                >
                  <circle
                    cx="30"
                    cy="30"
                    r="27"
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.2)"
                    strokeWidth="3"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r="27"
                    fill="none"
                    stroke={light.isOn ? light.css : 'var(--ygg-accent, #22d3ee)'}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="170"
                    className="ygg-hold-ring"
                    style={{ animationDuration: `${LONG_PRESS_MS}ms` }}
                  />
                </svg>
              )}

              <div
                className={`w-12 h-12 rounded-2xl border flex items-center justify-center transition-all duration-300 ${
                  light.isOn
                    ? 'border-white/30'
                    : 'bg-slate-900/90 border-slate-700/70 text-slate-400'
                }`}
                style={
                  light.isOn
                    ? {
                        background: `radial-gradient(circle at 32% 28%, #ffffff, ${light.css} 52%, color-mix(in srgb, ${light.css} 65%, #0f172a) 100%)`,
                        boxShadow: orbGlow,
                      }
                    : { boxShadow: orbGlow }
                }
              >
                <Lightbulb
                  className={`w-5 h-5 transition-colors ${
                    light.isOn ? 'text-slate-950/85' : 'text-slate-400'
                  }`}
                />
              </div>
            </div>

            {/* Tittel, status og subtil hold-indikator */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="ygg-heading text-sm sm:text-base font-semibold text-white truncate">
                  {title}
                </h2>
                {light.showsColor && light.isOn && (
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                    style={{ backgroundColor: light.css, boxShadow: `0 0 8px ${light.css}` }}
                  />
                )}
              </div>
              <div className="text-xs text-slate-300 tabular-nums truncate mt-0.5">{statusText}</div>
              <div className="text-[10px] text-slate-500 truncate mt-1">
                {holding ? t.light.holdingFeedback : t.light.holdHint}
              </div>
            </div>

            {/* Tydelig PÅ / AV statusbadge */}
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border tabular-nums shrink-0 transition-colors ${
                light.isOn
                  ? 'bg-white/12 border-white/25 text-white'
                  : 'bg-slate-900/80 border-slate-800 text-slate-400'
              }`}
              style={
                light.isOn
                  ? {
                      borderColor: `color-mix(in srgb, ${light.css} 55%, transparent)`,
                      boxShadow: `0 0 12px -4px ${light.css}`,
                    }
                  : undefined
              }
            >
              {light.isOn ? (light.brightnessPct !== null ? `${light.brightnessPct} %` : t.on) : t.off}
            </span>
          </div>

          {/* 1-klikk detaljknapp (for mus / tastatur / rask åpning uten å holde) */}
          {!preview && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setOverlayOpen(true)
              }}
              title={t.light.openDetails}
              aria-label={`${title}: ${t.light.openDetails}`}
              className="w-9 h-9 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 hover:border-slate-500 text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Bunn-dimmerindikator langs hele knappen */}
        {light.canDim && (
          <div className="relative h-1 w-full bg-slate-950/70 overflow-hidden" aria-hidden="true">
            <div
              className="h-full transition-all duration-500 ease-out"
              style={{
                width: `${light.isOn ? level : 0}%`,
                background: `linear-gradient(90deg, color-mix(in srgb, ${light.css} 50%, #0f172a), ${light.css})`,
                boxShadow: light.isOn ? `0 0 10px ${light.css}` : undefined,
              }}
            />
          </div>
        )}
      </section>

      {overlay}
    </>
  )
}
