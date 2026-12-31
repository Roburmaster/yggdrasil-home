import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('../services/serverSync', () => ({ canControl: () => true }))

import {
  buildThrottleTicks,
  computeEffectiveMax,
  getSegmentColor,
  PowerThrottleCard,
} from './PowerThrottleCard'
import { CustomEntityCard } from './CustomEntityCard'
import { LanguageProvider } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'

afterEach(() => vi.unstubAllGlobals())

describe('PowerThrottleCard scale & color math', () => {
  it('keeps base max for normal loads and steps up cleanly on overload', () => {
    expect(computeEffectiveMax(8000, 'W', 3420, 4100, 5000)).toBe(8000)
    expect(computeEffectiveMax(8000, 'W', 8200, 8200, 5000)).toBe(10000)
    expect(computeEffectiveMax(8000, 'W', 11200, 11200, 5000)).toBe(15000)
    expect(computeEffectiveMax(100, '%', 75)).toBe(100)
  })

  it('keeps the chosen range until a value is outside it', () => {
    expect(computeEffectiveMax(100, '%', 95)).toBe(100)
    expect(computeEffectiveMax(100, '%', 100)).toBe(100)
    expect(computeEffectiveMax(4000, 'W', 3800, 4000)).toBe(4000)
    expect(computeEffectiveMax(4000, 'W', 3800, 4100)).toBe(6000)
    expect(computeEffectiveMax(5000, 'W', 100, null, 5000)).toBe(6000)
  })

  it('produces mathematically linear kW ticks including the 5 kW threshold', () => {
    const ticks = buildThrottleTicks(0, 8000, 'W', 'nb-NO', 5000, '5 kW')
    const byLabel = Object.fromEntries(ticks.map((t) => [t.label, t]))
    expect(byLabel['0']?.pct).toBe(0)
    expect(byLabel['2 kW']?.pct).toBe(25)
    expect(byLabel['4 kW']?.pct).toBe(50)
    expect(byLabel['5 kW']?.pct).toBe(62.5)
    expect(byLabel['5 kW']?.isThreshold).toBe(true)
    expect(byLabel['6 kW']?.pct).toBe(75)
    expect(byLabel['8 kW']?.pct).toBe(100)
  })

  it('progresses from emerald -> cyan -> amber -> orange -> rose across the threshold', () => {
    const tRatio = 5000 / 8000 // 0.625
    expect(getSegmentColor(0.05, tRatio)).toBe('#10b981')
    expect(getSegmentColor(0.35, tRatio)).toBe('#22d3ee')
    expect(getSegmentColor(0.48, tRatio)).toBe('#f59e0b')
    expect(getSegmentColor(0.60, tRatio)).toBe('#f97316')
    expect(getSegmentColor(0.70, tRatio)).toBe('#f43f5e')
  })
})

describe('PowerThrottleCard rendering', () => {
  it('renders normal load with meter ARIA, threshold badge, peak-hold marker and footer', () => {
    const html = renderToStaticMarkup(
      <PowerThrottleCard
        title="Sanntidseffekt"
        subtitle="Hovedmåler · Throttle"
        value={3420}
        displayValue="3 420"
        unit="W"
        max={8000}
        threshold={5000}
        thresholdLabel="5 kW"
        peakValue={4100}
        peakLabel="Nylig topp (15 min): 4 100 W"
        statusPill={{ label: '3,42 kW · Trinn 2', tone: 'cyan' }}
        footer={<span>1 580 W til grense</span>}
      />
    )
    expect(html).toContain('role="meter"')
    expect(html).toContain('aria-valuenow="3420"')
    expect(html).toContain('aria-valuemax="8000"')
    expect(html).toContain('3 420')
    expect(html).toContain('3,42 kW · Trinn 2')
    expect(html).toContain('5 kW')
    expect(html).toContain('Nylig topp (15 min): 4 100 W')
    expect(html).toContain('1 580 W til grense')
  })

  it('highlights overload ring and omits peak-hold when current equals peak', () => {
    const html = renderToStaticMarkup(
      <PowerThrottleCard
        title="Sanntidseffekt"
        value={5680}
        displayValue="5 680"
        unit="W"
        max={8000}
        threshold={5000}
        thresholdLabel="5 kW"
        peakValue={5680}
        peakLabel="Peak 5 680 W"
        statusPill={{ label: '5,68 kW · Over grense', tone: 'rose' }}
      />
    )
    expect(html).toContain('ring-rose-500/35')
    expect(html).toContain('5,68 kW · Over grense')
    expect(html).not.toContain('Peak 5 680 W')
  })

  it('renders cleanly when value is null', () => {
    const html = renderToStaticMarkup(
      <PowerThrottleCard title="Sanntidseffekt" value={null} displayValue="—" unit="W" max={8000} />
    )
    expect(html).toContain('role="meter"')
    expect(html).toContain('—')
  })

  it.each(['nb', 'en'] as const)('renders CustomEntityCard in throttle style (%s)', (lang) => {
    vi.stubGlobal('localStorage', { getItem: () => lang })
    const entity: HAEntityState = {
      entity_id: 'sensor.demo_charger_power',
      state: '2450',
      attributes: { friendly_name: 'Charger Power', unit_of_measurement: 'W' },
      last_changed: '2026-12-31T15:00:00Z',
      last_updated: '2026-12-31T15:00:00Z',
    }
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <CustomEntityCard
          card={{
            id: 'c1',
            type: 'entity',
            entityId: entity.entity_id,
            entityStyle: 'throttle',
            gaugeMax: 4000,
            width: 'full',
          }}
          states={{ [entity.entity_id]: entity }}
          showcase={{
            states: { [entity.entity_id]: entity },
            nowMs: Date.parse('2026-12-31T15:00:10Z'),
            serviceBusy: null,
            loadHistory: async () => ({}),
            subscribeForecast: () => () => {},
            assetUrl: (p) => p,
            onCallService: () => {},
          }}
          loadHistory={async () => ({})}
          nowMs={Date.parse('2026-12-31T15:00:10Z')}
          serviceBusy={null}
          onCallService={() => {}}
        />
      </LanguageProvider>
    )
    expect(html).toContain('role="meter"')
    expect(html).toContain('Charger Power')
    expect(html).toContain('aria-valuemax="4000"')
    expect(html).toContain('sensor.demo_charger_power')
  })
})
