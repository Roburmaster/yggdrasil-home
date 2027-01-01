import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const shared = vi.hoisted(() => ({}) as { theme?: unknown })
vi.mock('../../services/serverSync', () => ({
  saveShared: vi.fn(), serverInfo: () => ({ serverMode: true, canEdit: true }), shared, canControl: () => true,
}))

import { ArcGauge } from '../../components/ArcGauge'
import ShowcaseCard from '../../components/showcase'
import { ShowcaseGallery } from '../../components/ShowcaseGallery'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { TRANSLATIONS } from '../../i18n/translations'
import { createInitialDemoStates } from '../../services/demoData'
import { SHOWCASE_STYLES } from '../../utils/showcase'
import { ThemeProvider } from '../ThemeContext'
import { dialLook, THEME_PRESETS, updateThemePart, type ThemeConfig } from '../themeConfig'

afterEach(() => vi.unstubAllGlobals())

const render = (node: React.ReactNode, theme: ThemeConfig = THEME_PRESETS.standard, lang = 'en') => {
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key.includes('lang') ? lang : null) })
  shared.theme = theme
  return renderToStaticMarkup(<LanguageProvider><ThemeProvider>{node}</ThemeProvider></LanguageProvider>)
}
const count = (html: string, part: string) => html.split(part).length - 1
const states = createInitialDemoStates()

describe('cards follow the theme', () => {
  it('gives each theme its own round meters', () => {
    expect(Object.values(THEME_PRESETS).map(dialLook)).toEqual(['standard', 'smooth', 'segments', 'classic'])
    expect(dialLook(updateThemePart(THEME_PRESETS.scifi, 'meterStyle', 'classic'))).toBe('classic')
  })

  it('draws the arc gauge in the look of the theme', () => {
    const gauge = (theme: ThemeConfig, value: number | null = 3000) => render(
      <ArcGauge title="Power" value={value} displayValue="3 000" unit="W" max={8000} tone="cyan" markers={[{ value: 5000, label: '5 kW', color: '#fb7185' }]} />, theme)
    const { standard, smooth, scifi, luxury } = THEME_PRESETS
    expect([standard, smooth, scifi, luxury].map(theme => count(gauge(theme), '<line '))).toEqual([1, 1, 45, 52])
    expect(gauge(smooth)).toContain('linearGradient')
    for (const theme of Object.values(THEME_PRESETS)) {
      for (const value of [null, 0, 3000, 99999]) {
        const html = gauge(theme, value)
        expect(html).toContain('5 kW')
        expect(html).not.toMatch(/NaN|undefined/)
      }
    }
  })

  it('draws the animated dials in the look of the theme', () => {
    const context = {
      states, nowMs: Date.now(), serviceBusy: null, loadHistory: async () => ({}), subscribeForecast: () => () => {}, assetUrl: () => null, onCallService: () => {},
    }
    const dial = (theme: ThemeConfig) => render(
      <ShowcaseCard context={context} card={{ id: 'x', type: 'entity', width: 'half', entityId: 'climate.demo_bedroom_heater', entityStyle: 'dial' }} />, theme)
    expect(new Set(Object.values(THEME_PRESETS).map(dial)).size).toBe(4)
    for (const theme of Object.values(THEME_PRESETS)) expect(dial(theme)).toContain('role="slider"')
  })
})

describe('gallery of animated cards', () => {
  it.each(['nb', 'en'] as const)('shows every card, and turns off those without a device (%s)', (lang) => {
    const t = TRANSLATIONS[lang].showcase
    const gallery = (from: typeof states) => render(<ShowcaseGallery states={from} onPick={() => {}} onPickCore={() => {}} onPickClock={() => {}} />, THEME_PRESETS.standard, lang)
    const full = gallery(states)
    for (const style of SHOWCASE_STYLES) expect(full).toContain(`aria-label="${t.styles[style]}"`)
    expect(full).not.toContain(t.noDevice)
    expect(count(gallery({}), t.noDevice)).toBe(SHOWCASE_STYLES.length)
    expect(count(gallery({ 'light.demo_hallway': states['light.demo_hallway'] }), t.noDevice)).toBe(SHOWCASE_STYLES.length - 2)
  })
})
