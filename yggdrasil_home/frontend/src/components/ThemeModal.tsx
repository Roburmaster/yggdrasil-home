import { useEffect, useState } from 'react'
import { Check, Laptop, Palette, RotateCcw, Sliders, Sparkles, Users, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import {
  ACCENT_SWATCHES,
  THEME_PRESETS,
  updateThemePart,
  type ThemeBackdrop,
  type ThemeConfig,
  type ThemeHeaterStyle,
  type ThemeMeterStyle,
  type ThemePalette,
  type ThemePresetId,
  type ThemeSurface,
  type ThemeTypography,
} from '../theme/themeConfig'
import { useTheme } from '../theme/ThemeContext'

interface ThemeModalProps {
  open: boolean
  onClose: () => void
}

type PresetCardId = Exclude<ThemePresetId, 'custom'>

function PresetMiniPreview({ id }: { id: PresetCardId }) {
  if (id === 'smooth') {
    return (
      <div className="h-14 rounded-xl bg-gradient-to-br from-[#121a26] via-[#0d141f] to-[#1a1816] border border-white/10 p-2.5 flex flex-col justify-between overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="w-10 h-1.5 rounded-full bg-slate-200/70" />
          <span className="w-5 h-1.5 rounded-full bg-amber-300/70" />
        </div>
        <div className="relative h-2 rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-400 opacity-90">
          <span className="absolute top-1/2 left-[58%] -translate-y-1/2 w-3 h-3 rounded-full bg-white/90 shadow-[0_0_8px_rgba(255,255,255,0.8)]" />
        </div>
        <div className="flex gap-1">
          <span className="flex-1 h-2 rounded-full bg-white/10" />
          <span className="flex-1 h-2 rounded-full bg-amber-300/25 border border-amber-300/40" />
          <span className="flex-1 h-2 rounded-full bg-white/10" />
        </div>
      </div>
    )
  }

  if (id === 'scifi') {
    return (
      <div
        className="h-14 rounded-md bg-[#080f1d] border border-cyan-400/40 p-2 flex flex-col justify-between overflow-hidden"
        style={{ backgroundImage: 'radial-gradient(rgba(0,229,255,0.18) 1px, transparent 1px)', backgroundSize: '8px 8px' }}
      >
        <div className="flex items-center justify-between">
          <span className="w-12 h-1.5 bg-cyan-300/80" />
          <span className="text-[8px] font-mono text-amber-300">[HUD]</span>
        </div>
        <div className="flex gap-[2px] h-2.5 items-center">
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              className="flex-1 h-full"
              style={{
                backgroundColor:
                  i < 4 ? '#10b981' : i < 8 ? '#00e5ff' : i < 10 ? '#f59e0b' : 'rgba(244,63,94,0.28)',
              }}
            />
          ))}
        </div>
        <div className="flex justify-between">
          <span className="w-8 h-1 bg-cyan-400/45" />
          <span className="w-6 h-1 bg-emerald-400/60" />
        </div>
      </div>
    )
  }

  if (id === 'luxury') {
    return (
      <div
        className="h-14 rounded-xl bg-gradient-to-b from-[#161922] to-[#0b0e15] border border-[#d4af77]/45 p-2.5 flex flex-col justify-between overflow-hidden"
        style={{ boxShadow: 'inset 0 0 0 2px #0b0e15, inset 0 0 0 3px rgba(212,175,119,0.2)' }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-serif text-[#f6f1e7] tracking-wider">22,0 °C</span>
          <span className="w-3 h-3 rounded-full bg-gradient-to-br from-[#e7c996] to-[#9b7642]" />
        </div>
        <div className="relative h-1.5 rounded-full bg-slate-800/90">
          <div className="h-full w-[62%] rounded-full bg-gradient-to-r from-[#b8935c] to-[#e6c792]" />
          <span className="absolute top-1/2 left-[62%] -translate-y-1/2 w-1.5 h-3 rounded-full bg-[#f0d5a4]" />
        </div>
        <div className="flex justify-between">
          <span className="w-9 h-1 rounded-full bg-[#d4af77]/45" />
          <span className="w-5 h-1 rounded-full bg-emerald-400/45" />
        </div>
      </div>
    )
  }

  // Standard (Yggdrasil Obsidian)
  return (
    <div className="h-14 rounded-xl bg-gradient-to-b from-[#151e30] to-[#0e1422] border border-slate-700/70 p-2 flex flex-col justify-between overflow-hidden">
      <div className="flex items-center justify-between">
        <span className="w-10 h-1.5 rounded bg-slate-300/70" />
        <span className="w-6 h-1.5 rounded-full bg-cyan-400/70" />
      </div>
      <div className="flex gap-[2px] h-2.5 items-center">
        {Array.from({ length: 14 }, (_, i) => (
          <span
            key={i}
            className="flex-1 h-full rounded-[2px]"
            style={{
              backgroundColor:
                i < 5 ? '#10b981' : i < 9 ? '#22d3ee' : i < 11 ? '#f59e0b' : 'rgba(148,163,184,0.2)',
            }}
          />
        ))}
      </div>
      <div className="flex justify-between">
        <span className="w-8 h-1 rounded bg-slate-500/50" />
        <span className="w-7 h-1 rounded bg-emerald-400/60" />
      </div>
    </div>
  )
}

function TokenGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (next: T) => void
}) {
  return (
    <div role="group" aria-label={label}>
      <div className="text-[11px] font-medium text-slate-400 mb-1.5">{label}</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {options.map(([opt, name]) => {
          const active = opt === value
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt)}
              className={`px-2.5 py-2 rounded-xl text-xs font-medium border transition cursor-pointer truncate ${
                active
                  ? 'ygg-accent-pill shadow-sm'
                  : 'bg-slate-950/75 border-slate-800 text-slate-300 hover:text-white hover:border-slate-600'
              }`}
            >
              {name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ThemeModal({ open, onClose }: ThemeModalProps) {
  const { t } = useLanguage()
  const {
    savedTheme,
    sharedTheme,
    deviceOverride,
    canEditShared,
    setPreviewTheme,
    saveSharedTheme,
    saveDeviceTheme,
    clearDeviceOverride,
  } = useTheme()

  const [draft, setDraft] = useState<ThemeConfig>(savedTheme)
  const [composerOpen, setComposerOpen] = useState(savedTheme.preset === 'custom')

  useEffect(() => {
    if (open) {
      setDraft(savedTheme)
      setComposerOpen(savedTheme.preset === 'custom')
    }
  }, [open, savedTheme])

  // Live preview the draft across both CSS tokens and React cards while the modal is open.
  useEffect(() => {
    if (!open) return
    setPreviewTheme(draft)
    return () => {
      setPreviewTheme(null)
    }
  }, [open, draft, setPreviewTheme])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const presetList: PresetCardId[] = ['standard', 'smooth', 'scifi', 'luxury']
  const surfaceOptions: readonly (readonly [ThemeSurface, string])[] = [
    ['standard', t.themeStudio.surfaces.standard],
    ['smooth', t.themeStudio.surfaces.smooth],
    ['scifi', t.themeStudio.surfaces.scifi],
    ['luxury', t.themeStudio.surfaces.luxury],
  ]
  const backdropOptions: readonly (readonly [ThemeBackdrop, string])[] = [
    ['obsidian', t.themeStudio.backdrops.obsidian],
    ['mist', t.themeStudio.backdrops.mist],
    ['grid', t.themeStudio.backdrops.grid],
    ['bronze', t.themeStudio.backdrops.bronze],
  ]
  const paletteOptions: readonly (readonly [ThemePalette, string])[] = [
    ['standard', t.themeStudio.palettes.standard],
    ['smooth', t.themeStudio.palettes.smooth],
    ['scifi', t.themeStudio.palettes.scifi],
    ['luxury', t.themeStudio.palettes.luxury],
  ]
  const typographyOptions: readonly (readonly [ThemeTypography, string])[] = [
    ['sans', t.themeStudio.typographies.sans],
    ['hud', t.themeStudio.typographies.hud],
    ['serif', t.themeStudio.typographies.serif],
  ]
  const meterOptions: readonly (readonly [ThemeMeterStyle, string])[] = [
    ['segmented', t.themeStudio.meters.segmented],
    ['smooth', t.themeStudio.meters.smooth],
    ['classic', t.themeStudio.meters.classic],
  ]
  const heaterOptions: readonly (readonly [ThemeHeaterStyle, string])[] = [
    ['nordic', t.themeStudio.heaters.nordic],
    ['smooth', t.themeStudio.heaters.smooth],
    ['scifi', t.themeStudio.heaters.scifi],
    ['luxury', t.themeStudio.heaters.luxury],
  ]

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.themeStudio.title}
        className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-[#0e1525] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Palette className="w-5 h-5 shrink-0" style={{ color: 'var(--ygg-accent)' }} />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">{t.themeStudio.title}</h2>
              <p className="text-xs text-slate-400 truncate">{t.themeStudio.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {/* Device override status banner */}
          {deviceOverride && (
            <div className="rounded-xl bg-slate-900/85 border border-slate-700/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300 flex items-center gap-2">
                <Laptop className="w-4 h-4 text-cyan-400 shrink-0" />
                {t.themeStudio.deviceOverrideActive(t.themeStudio.presets[sharedTheme.preset].name)}
              </span>
              <button
                type="button"
                onClick={() => {
                  clearDeviceOverride()
                  setDraft(sharedTheme)
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t.themeStudio.followShared}
              </button>
            </div>
          )}

          {/* 4 ferdige helhetstemaer */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {t.themeStudio.presetsHeading}
              </span>
              {draft.preset === 'custom' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ygg-accent-pill border">
                  <Sparkles className="w-3 h-3" />
                  {t.themeStudio.presets.custom.name}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {presetList.map((id) => {
                const selected = draft.preset === id
                const meta = t.themeStudio.presets[id]
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDraft(THEME_PRESETS[id])}
                    className={`rounded-2xl p-3 text-left border transition cursor-pointer flex flex-col gap-2.5 ${
                      selected
                        ? 'ygg-accent-pill shadow-lg'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <PresetMiniPreview id={id} />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{meta.name}</div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{meta.desc}</p>
                      </div>
                      {selected && (
                        <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Sett sammen eget tema */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              aria-expanded={composerOpen}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-800/40 transition cursor-pointer"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Sliders className="w-4 h-4" style={{ color: 'var(--ygg-accent)' }} />
                {t.themeStudio.composerTitle}
              </span>
              <span className="text-xs text-slate-400">
                {composerOpen ? t.themeStudio.hideComposer : t.themeStudio.showComposer}
              </span>
            </button>

            {composerOpen && (
              <div className="px-4 pb-4 pt-1 space-y-4 border-t border-slate-800/80">
                <p className="text-xs text-slate-400">{t.themeStudio.composerHint}</p>

                <TokenGroup
                  label={t.themeStudio.surfaceLabel}
                  value={draft.surface}
                  options={surfaceOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'surface', v))}
                />
                <TokenGroup
                  label={t.themeStudio.backdropLabel}
                  value={draft.backdrop}
                  options={backdropOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'backdrop', v))}
                />
                <TokenGroup
                  label={t.themeStudio.paletteLabel}
                  value={draft.palette}
                  options={paletteOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'palette', v))}
                />
                <TokenGroup
                  label={t.themeStudio.typographyLabel}
                  value={draft.typography}
                  options={typographyOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'typography', v))}
                />
                <TokenGroup
                  label={t.themeStudio.meterStyleLabel}
                  value={draft.meterStyle}
                  options={meterOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'meterStyle', v))}
                />
                <TokenGroup
                  label={t.themeStudio.heaterStyleLabel}
                  value={draft.heaterStyle}
                  options={heaterOptions}
                  onChange={(v) => setDraft((prev) => updateThemePart(prev, 'heaterStyle', v))}
                />

                {/* Egen aksentfarge */}
                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                    {t.themeStudio.accentLabel}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_SWATCHES.map((swatch) => {
                      const active = draft.accentHex === swatch.hex
                      return (
                        <button
                          key={swatch.label}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDraft((prev) => updateThemePart(prev, 'accentHex', swatch.hex))}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition cursor-pointer ${
                            active
                              ? 'border-white/60 bg-slate-800 text-white'
                              : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          {swatch.hex ? (
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                              style={{ backgroundColor: swatch.hex }}
                            />
                          ) : (
                            <RotateCcw className="w-3 h-3 text-slate-400" />
                          )}
                          <span>{swatch.hex ? swatch.label : t.themeStudio.accentAuto}</span>
                        </button>
                      )
                    })}

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-800 bg-slate-950/75 text-xs text-slate-300 cursor-pointer hover:border-slate-600">
                      <input
                        type="color"
                        aria-label={t.themeStudio.accentCustom}
                        value={draft.accentHex || '#22d3ee'}
                        onChange={(e) => setDraft((prev) => updateThemePart(prev, 'accentHex', e.target.value))}
                        className="w-4 h-4 rounded bg-transparent border-0 cursor-pointer p-0"
                      />
                      <span>{t.themeStudio.accentCustom}</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            {t.cancel}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                saveDeviceTheme(draft)
                onClose()
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-100 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Laptop className="w-3.5 h-3.5 text-slate-300" />
              <span>{t.themeStudio.applyThisDevice}</span>
            </button>

            {canEditShared && (
              <button
                type="button"
                onClick={() => {
                  saveSharedTheme(draft)
                  onClose()
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1.5 transition cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{t.themeStudio.applyAllDevices}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
