import { useCallback, useEffect, useRef, useState } from 'react'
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

const CIRCLE_RADIUS = 45
const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS // ~282.74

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
 * Compact circular on/off light button with outer long-press progress ring.
 * - Short tap/click toggles the light on/off immediately.
 * - Long press (hold ~420 ms) or right-click opens a centered floating light studio
 *   overlay above all other cards (color wheel, brightness ring, moods, sliders & RGB swatches).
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

  const button = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!overlayOpen) return
    const opener = button.current
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverlayOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus({ preventScroll: true })
    }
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

  const brightnessArcDash = light.isOn && light.canDim
    ? `${(level / 100) * CIRCLE_CIRCUMFERENCE} ${CIRCLE_CIRCUMFERENCE}`
    : `0 ${CIRCLE_CIRCUMFERENCE}`

  const overlay = overlayOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} — ${t.light.detailsTitle}`}
          className="fixed inset-0 z-[120] bg-slate-950/85 flex items-center justify-center p-4 ygg-overlay-fade"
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
                  ref={closeButton}
                  type="button"
                  onClick={() => setOverlayOpen(false)}
                  aria-label={t.light.closeDetails}
                  className="w-8 h-8 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/70 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Full detaljstyring i senter av skjermen */}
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
      <div
        data-compact-light-button="true"
        data-holding={holding ? 'true' : 'false'}
        className={`@container flex flex-col items-center gap-2 select-none ${preview ? 'w-[104px]' : 'w-full'}`}
      >
        {/* Selve den lille sirkelknappen: kort klikk = av/på, hold = åpne senter-overlay */}
        <div
          ref={button}
          role="button"
          tabIndex={preview ? -1 : 0}
          aria-pressed={light.isOn}
          aria-label={`${title}: ${statusText}. ${t.light.holdHint}`}
          aria-disabled={locked || busy}
          title={`${title} · ${statusText} (${t.light.holdHint})`}
          className={`relative w-full max-w-64 aspect-square rounded-full flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-transform duration-200 ${
            holding ? 'scale-[0.93]' : 'hover:scale-[1.03] active:scale-95'
          } ${preview ? 'cursor-default' : locked ? 'opacity-60 cursor-pointer' : 'cursor-pointer'}`}
          style={{ touchAction: 'pan-y' }}
          {...handlers}
        >
          {/* Ambient glød bak sirkelen når lyset er på */}
          {light.isOn && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1.5 rounded-full blur-md transition-opacity duration-500"
              style={{
                opacity: 0.25 + (level / 100) * 0.4,
                background: light.css,
              }}
            />
          )}

          {/* Ytre SVG-ring: lysstyrke-halo (hvile) og animert long-press ring (hold) */}
          <svg
            viewBox="0 0 100 100"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
          >
            {/* Bakgrunnsspor */}
            <circle
              cx="50"
              cy="50"
              r={CIRCLE_RADIUS}
              fill="none"
              stroke="rgba(148, 163, 184, 0.16)"
              strokeWidth="3.5"
            />
            {/* Subtil lysstyrke-bue når lyset er på */}
            {!holding && light.isOn && light.canDim && (
              <circle
                cx="50"
                cy="50"
                r={CIRCLE_RADIUS}
                fill="none"
                stroke={light.css}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={brightnessArcDash}
                className="transition-all duration-500"
                style={{ opacity: 0.85 }}
              />
            )}
            {/* Animasjonsring under long press */}
            {holding && (
              <circle
                cx="50"
                cy="50"
                r={CIRCLE_RADIUS}
                fill="none"
                stroke={light.isOn ? '#ffffff' : 'var(--ygg-accent, #22d3ee)'}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={CIRCLE_CIRCUMFERENCE}
                className="ygg-hold-ring"
                style={{ animationDuration: `${LONG_PRESS_MS}ms` }}
              />
            )}
          </svg>

          {/* Indre sirkel-puck */}
          <div
            className={`relative w-[80%] h-[80%] rounded-full border flex flex-col items-center justify-center gap-0.5 transition-all duration-300 ${
              light.isOn
                ? 'border-white/35'
                : 'bg-gradient-to-b from-[#172033] to-[#0d1320] border-slate-700/75 text-slate-400'
            }`}
            style={
              light.isOn
                ? {
                    background: `radial-gradient(circle at 35% 28%, #ffffff 0%, ${light.css} 48%, color-mix(in srgb, ${light.css} 62%, #0f172a) 100%)`,
                    boxShadow: `0 0 ${16 + Math.round(level * 0.22)}px color-mix(in srgb, ${light.css} 55%, transparent), inset 0 1px 1px rgba(255,255,255,0.55)`,
                  }
                : {
                    boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.6), 0 6px 16px -6px rgba(0,0,0,0.75)',
                  }
            }
          >
            <Lightbulb
              className={`w-6 h-6 @min-[9rem]:w-10 @min-[9rem]:h-10 transition-colors ${
                light.isOn ? 'text-slate-950/85' : 'text-slate-400'
              }`}
            />
            <span
              className={`text-[10px] @min-[9rem]:text-base font-bold tabular-nums leading-none ${
                light.isOn ? 'text-slate-950/80' : 'text-slate-500'
              }`}
            >
              {!light.available
                ? '—'
                : light.isOn
                  ? light.brightnessPct !== null
                    ? `${light.brightnessPct} %`
                    : t.on
                  : t.off}
            </span>
          </div>
        </div>

        {/* Kort, rent navn under sirkelen */}
        <span className="ygg-heading text-[11px] sm:text-xs font-medium text-slate-200 text-center leading-tight line-clamp-2 w-full px-0.5">
          {title}
        </span>
      </div>

      {overlay}
    </>
  )
}
