import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('../services/serverSync', () => ({ canControl: () => true }))

import { CustomEntityCard } from './CustomEntityCard'
import { CompactLightButton } from './CompactLightButton'
import { LanguageProvider } from '../i18n/LanguageContext'
import { TRANSLATIONS } from '../i18n/translations'
import type { HAEntityState } from '../types/ha'
import type { ShowcaseContext } from './showcase/parts'

afterEach(() => vi.unstubAllGlobals())

function makeLight(overrides: Partial<HAEntityState> = {}): HAEntityState {
  return {
    entity_id: 'light.demo_living_room',
    state: 'on',
    attributes: {
      friendly_name: 'Stue Taklys',
      supported_color_modes: ['color_temp', 'hs'],
      color_mode: 'color_temp',
      brightness: 179, // ~70%
      color_temp_kelvin: 2900,
      min_color_temp_kelvin: 2000,
      max_color_temp_kelvin: 6500,
      supported_features: 4,
      effect_list: ['Aurora', 'Candle'],
    },
    last_changed: '2027-01-01T08:00:00Z',
    last_updated: '2027-01-01T08:00:00Z',
    ...overrides,
  }
}

function makeShowcase(entity: HAEntityState): ShowcaseContext {
  return {
    states: { [entity.entity_id]: entity },
    nowMs: Date.parse('2027-01-01T08:00:10Z'),
    serviceBusy: null,
    loadHistory: async () => ({}),
    subscribeForecast: () => () => {},
    assetUrl: (p) => p,
    onCallService: () => {},
  }
}

describe('CompactLightButton & CustomEntityCard dual-mode rendering', () => {
  it.each(['nb', 'en'] as const)('renders compact on/off button with brightness, kelvin and hold hint (%s)', (lang) => {
    vi.stubGlobal('localStorage', { getItem: () => lang })
    const light = makeLight()
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <CompactLightButton
          card={{ id: 'l1', type: 'entity', entityId: light.entity_id, entityStyle: 'toggle', compactButton: true, width: 'half' }}
          title="Stue Taklys"
          entityId={light.entity_id}
          entity={light}
          showcase={makeShowcase(light)}
          busy={false}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(html).toContain('data-compact-light-button="true"')
    expect(html).toContain('Stue Taklys')
    expect(html).toContain('70 %')
    expect(html).toContain('2900 K')
    expect(html).toContain(TRANSLATIONS[lang].light.holdHint.replace(/&/g, '&amp;'))
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain(TRANSLATIONS[lang].light.openDetails)
  })

  it('renders OFF state cleanly without brightness percentage', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'nb' })
    const light = makeLight({ state: 'off' })
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <CompactLightButton
          card={{ id: 'l2', type: 'entity', entityId: light.entity_id, entityStyle: 'toggle', compactButton: true, width: 'half' }}
          title="Stue Taklys"
          entityId={light.entity_id}
          entity={light}
          showcase={makeShowcase(light)}
          busy={false}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('Av')
  })

  it('switches CustomEntityCard between normal full LightCard and compact button for toggle & aura', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'nb' })
    const light = makeLight()
    const showcase = makeShowcase(light)

    // Default (compactButton omitted): renders normal full LightCard
    const fullHtml = renderToStaticMarkup(
      <LanguageProvider>
        <CustomEntityCard
          card={{ id: 'c-full', type: 'entity', entityId: light.entity_id, entityStyle: 'toggle', width: 'half' }}
          states={{ [light.entity_id]: light }}
          showcase={showcase}
          loadHistory={async () => ({})}
          nowMs={Date.parse('2027-01-01T08:00:10Z')}
          serviceBusy={null}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(fullHtml).not.toContain('data-compact-light-button="true"')
    expect(fullHtml).toContain('Lysstyrke')

    // Compact button enabled on toggle style
    const compactToggleHtml = renderToStaticMarkup(
      <LanguageProvider>
        <CustomEntityCard
          card={{ id: 'c-btn', type: 'entity', entityId: light.entity_id, entityStyle: 'toggle', compactButton: true, width: 'half' }}
          states={{ [light.entity_id]: light }}
          showcase={showcase}
          loadHistory={async () => ({})}
          nowMs={Date.parse('2027-01-01T08:00:10Z')}
          serviceBusy={null}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(compactToggleHtml).toContain('data-compact-light-button="true"')

    // Compact button enabled on aura showcase style
    const compactAuraHtml = renderToStaticMarkup(
      <LanguageProvider>
        <CustomEntityCard
          card={{ id: 'c-aura-btn', type: 'entity', entityId: light.entity_id, entityStyle: 'aura', compactButton: true, width: 'half' }}
          states={{ [light.entity_id]: light }}
          showcase={showcase}
          loadHistory={async () => ({})}
          nowMs={Date.parse('2027-01-01T08:00:10Z')}
          serviceBusy={null}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(compactAuraHtml).toContain('data-compact-light-button="true"')
  })
})
