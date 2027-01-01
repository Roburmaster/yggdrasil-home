import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('../../services/serverSync', () => ({
  saveShared: vi.fn(),
  serverInfo: () => ({ serverMode: true, canEdit: true }),
  shared: {},
}))

import {
  DEFAULT_THEME,
  THEME_PRESETS,
  detectPreset,
  hexToRgbTuple,
  isValidHexColor,
  normalizeThemeConfig,
  updateThemePart,
} from '../themeConfig'
import { ThemeProvider } from '../ThemeContext'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { ThemeModal } from '../../components/ThemeModal'
import { PowerThrottleCard } from '../../components/PowerThrottleCard'
import { TRANSLATIONS } from '../../i18n/translations'

afterEach(() => vi.unstubAllGlobals())

describe('themeConfig presets, custom composer & sanitization', () => {
  it('recognizes all 4 built-in presets and marks mixed tokens as custom', () => {
    for (const [id, preset] of Object.entries(THEME_PRESETS)) {
      expect(normalizeThemeConfig(preset)).toEqual(preset)
      expect(detectPreset(preset)).toBe(id)
    }

    const custom = updateThemePart(THEME_PRESETS.luxury, 'backdrop', 'grid')
    expect(custom.preset).toBe('custom')
    expect(custom.surface).toBe('luxury')
    expect(custom.backdrop).toBe('grid')

    const restored = updateThemePart(custom, 'backdrop', 'bronze')
    expect(restored.preset).toBe('luxury')
  })

  it('rejects invalid token values and malformed accent colors safely', () => {
    expect(normalizeThemeConfig(null)).toEqual(DEFAULT_THEME)
    expect(normalizeThemeConfig([])).toEqual(DEFAULT_THEME)
    expect(normalizeThemeConfig({ preset: 'constructor' })).toEqual(DEFAULT_THEME)
    expect(
      normalizeThemeConfig({
        preset: 'luxury',
        surface: 'invalid',
        accentHex: 'javascript:alert(1)',
      })
    ).toEqual(THEME_PRESETS.luxury)

    expect(isValidHexColor('#D4AF77')).toBe(true)
    expect(isValidHexColor('#fff')).toBe(false)
    expect(isValidHexColor('cyan')).toBe(false)
    expect(hexToRgbTuple('#d4af77')).toBe('212, 175, 119')
    expect(hexToRgbTuple('bad')).toBeNull()
  })

  it('normalizes valid custom hex accent to lowercase and switches to custom preset', () => {
    const accented = updateThemePart(THEME_PRESETS.standard, 'accentHex', '#D4AF77')
    expect(accented.preset).toBe('custom')
    expect(accented.accentHex).toBe('#d4af77')
  })
})

describe('ThemeModal & themed PowerThrottleCard rendering', () => {
  it.each(['nb', 'en'] as const)('renders ThemeModal with all 4 presets and scope controls (%s)', (lang) => {
    vi.stubGlobal('localStorage', { getItem: () => lang })
    const ts = TRANSLATIONS[lang].themeStudio
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <ThemeProvider>
          <ThemeModal open onClose={() => {}} />
        </ThemeProvider>
      </LanguageProvider>
    )
    expect(html).toContain(ts.title.replace(/&/g, '&amp;'))
    expect(html).toContain(ts.presets.standard.name)
    expect(html).toContain(ts.presets.smooth.name)
    expect(html).toContain(ts.presets.scifi.name)
    expect(html).toContain(ts.presets.luxury.name)
    expect(html).toContain(ts.composerTitle)
    expect(html).toContain(ts.applyAllDevices)
    expect(html).toContain(ts.applyThisDevice)
  })

  it.each(['segmented', 'smooth', 'classic'] as const)('renders PowerThrottleCard in %s meter style', (meterStyle) => {
    const html = renderToStaticMarkup(
      <PowerThrottleCard
        title="Sanntidseffekt"
        value={3420}
        displayValue="3 420"
        unit="W"
        max={8000}
        threshold={5000}
        thresholdLabel="5 kW"
        peakValue={4100}
        peakLabel="Topp 4 100 W"
        meterStyle={meterStyle}
      />
    )
    expect(html).toContain('role="meter"')
    expect(html).toContain(`data-meter-style="${meterStyle}"`)
    expect(html).toContain('3 420')
    expect(html).toContain('5 kW')
  })
})
