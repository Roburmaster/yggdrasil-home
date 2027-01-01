export type ThemePresetId = 'standard' | 'smooth' | 'scifi' | 'luxury' | 'custom'
export type ThemeSurface = 'standard' | 'smooth' | 'scifi' | 'luxury'
export type ThemeBackdrop = 'obsidian' | 'mist' | 'grid' | 'bronze'
export type ThemePalette = 'standard' | 'smooth' | 'scifi' | 'luxury'
export type ThemeTypography = 'sans' | 'hud' | 'serif'
export type ThemeMeterStyle = 'segmented' | 'smooth' | 'classic'
export type ThemeHeaterStyle = 'nordic' | 'smooth' | 'scifi' | 'luxury'

export interface ThemeConfig {
  preset: ThemePresetId
  surface: ThemeSurface
  backdrop: ThemeBackdrop
  palette: ThemePalette
  typography: ThemeTypography
  meterStyle: ThemeMeterStyle
  /** For the panel heater card. Not offered as a choice until that card exists. */
  heaterStyle: ThemeHeaterStyle
  /** Optional custom hex accent (#rrggbb). Empty string uses palette default. */
  accentHex: string
}

export const THEME_PRESETS: Record<Exclude<ThemePresetId, 'custom'>, ThemeConfig> = {
  standard: {
    preset: 'standard',
    surface: 'standard',
    backdrop: 'obsidian',
    palette: 'standard',
    typography: 'sans',
    meterStyle: 'segmented',
    heaterStyle: 'nordic',
    accentHex: '',
  },
  smooth: {
    preset: 'smooth',
    surface: 'smooth',
    backdrop: 'mist',
    palette: 'smooth',
    typography: 'sans',
    meterStyle: 'smooth',
    heaterStyle: 'smooth',
    accentHex: '',
  },
  scifi: {
    preset: 'scifi',
    surface: 'scifi',
    backdrop: 'grid',
    palette: 'scifi',
    typography: 'hud',
    meterStyle: 'segmented',
    heaterStyle: 'scifi',
    accentHex: '',
  },
  luxury: {
    preset: 'luxury',
    surface: 'luxury',
    backdrop: 'bronze',
    palette: 'luxury',
    typography: 'serif',
    meterStyle: 'classic',
    heaterStyle: 'luxury',
    accentHex: '',
  },
}

const PALETTE_ACCENT: Record<ThemePalette, string> = { standard: '#22d3ee', smooth: '#38bdf8', scifi: '#00e5ff', luxury: '#d4af77' }

/** The accent as a number color, for drawings that cannot use CSS variables. */
export const accentOf = (theme: ThemeConfig) => theme.accentHex || PALETTE_ACCENT[theme.palette]

export type DialLook = 'standard' | 'smooth' | 'segments' | 'classic'

/** How round gauges and dials are drawn. Segmented meters keep the original arc, except in the HUD. */
export const dialLook = (theme: ThemeConfig): DialLook =>
  theme.meterStyle !== 'segmented' ? theme.meterStyle : theme.surface === 'scifi' ? 'segments' : 'standard'

export const DEFAULT_THEME: ThemeConfig = THEME_PRESETS.standard

export const ACCENT_SWATCHES = [
  { hex: '', label: 'Auto' },
  { hex: '#22d3ee', label: 'Cyan' },
  { hex: '#10b981', label: 'Emerald' },
  { hex: '#f59e0b', label: 'Amber' },
  { hex: '#d4af77', label: 'Champagne' },
  { hex: '#38bdf8', label: 'Arctic' },
  { hex: '#a78bfa', label: 'Violet' },
  { hex: '#fb7185', label: 'Rose' },
] as const

const SURFACES = new Set<ThemeSurface>(['standard', 'smooth', 'scifi', 'luxury'])
const BACKDROPS = new Set<ThemeBackdrop>(['obsidian', 'mist', 'grid', 'bronze'])
const PALETTES = new Set<ThemePalette>(['standard', 'smooth', 'scifi', 'luxury'])
const TYPOGRAPHIES = new Set<ThemeTypography>(['sans', 'hud', 'serif'])
const METER_STYLES = new Set<ThemeMeterStyle>(['segmented', 'smooth', 'classic'])
const HEATER_STYLES = new Set<ThemeHeaterStyle>(['nordic', 'smooth', 'scifi', 'luxury'])

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
}

export function hexToRgbTuple(hex: string): string | null {
  if (!isValidHexColor(hex)) return null
  const r = Number.parseInt(hex.slice(1, 3), 16)
  const g = Number.parseInt(hex.slice(3, 5), 16)
  const b = Number.parseInt(hex.slice(5, 7), 16)
  return `${r}, ${g}, ${b}`
}

/**
 * Matches a set of theme tokens to one of the 4 built-in presets, or returns 'custom'.
 */
export function detectPreset(config: Omit<ThemeConfig, 'preset'>): ThemePresetId {
  for (const [id, preset] of Object.entries(THEME_PRESETS) as Array<[Exclude<ThemePresetId, 'custom'>, ThemeConfig]>) {
    if (
      preset.surface === config.surface &&
      preset.backdrop === config.backdrop &&
      preset.palette === config.palette &&
      preset.typography === config.typography &&
      preset.meterStyle === config.meterStyle &&
      preset.heaterStyle === config.heaterStyle &&
      preset.accentHex === config.accentHex
    ) {
      return id
    }
  }
  return 'custom'
}

export function normalizeThemeConfig(raw: unknown): ThemeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_THEME
  const obj = raw as Record<string, unknown>

  const base =
    typeof obj.preset === 'string' && Object.hasOwn(THEME_PRESETS, obj.preset)
      ? THEME_PRESETS[obj.preset as Exclude<ThemePresetId, 'custom'>]
      : DEFAULT_THEME

  const surface = SURFACES.has(obj.surface as ThemeSurface) ? (obj.surface as ThemeSurface) : base.surface
  const backdrop = BACKDROPS.has(obj.backdrop as ThemeBackdrop) ? (obj.backdrop as ThemeBackdrop) : base.backdrop
  const palette = PALETTES.has(obj.palette as ThemePalette) ? (obj.palette as ThemePalette) : base.palette
  const typography = TYPOGRAPHIES.has(obj.typography as ThemeTypography)
    ? (obj.typography as ThemeTypography)
    : base.typography
  const meterStyle = METER_STYLES.has(obj.meterStyle as ThemeMeterStyle)
    ? (obj.meterStyle as ThemeMeterStyle)
    : base.meterStyle
  const heaterStyle = HEATER_STYLES.has(obj.heaterStyle as ThemeHeaterStyle)
    ? (obj.heaterStyle as ThemeHeaterStyle)
    : base.heaterStyle
  const accentHex = isValidHexColor(obj.accentHex) ? obj.accentHex.toLowerCase() : ''

  const tokens = { surface, backdrop, palette, typography, meterStyle, heaterStyle, accentHex }
  return { preset: detectPreset(tokens), ...tokens }
}

export function updateThemePart<K extends keyof Omit<ThemeConfig, 'preset'>>(
  current: ThemeConfig,
  key: K,
  value: ThemeConfig[K]
): ThemeConfig {
  const nextTokens = {
    surface: current.surface,
    backdrop: current.backdrop,
    palette: current.palette,
    typography: current.typography,
    meterStyle: current.meterStyle,
    heaterStyle: current.heaterStyle,
    accentHex: current.accentHex,
    [key]: key === 'accentHex' ? (isValidHexColor(value) ? (value as string).toLowerCase() : '') : value,
  }
  return { preset: detectPreset(nextTokens), ...nextTokens }
}
