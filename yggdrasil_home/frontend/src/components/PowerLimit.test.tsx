import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('../services/serverSync', () => ({ canControl: () => true }))

import { powerGoals, PowerGoalsContext, powerToneFor, storedLimit } from '../config/powerLimit'
import { LanguageProvider } from '../i18n/LanguageContext'
import { TRANSLATIONS } from '../i18n/translations'
import { computeElviaMonthlySummary } from '../services/elvia'
import { computeRemainingHourBudgetKwh } from '../utils/hybridEnergy'
import { EffektvaktCard } from './EffektvaktCard'
import { ElviaCard } from './ElviaCard'
import { PowerChart } from './PowerChart'
import { PowerLimitPanel } from './PowerLimitPanel'

afterEach(() => vi.unstubAllGlobals())

const render = (node: ReactNode, limitKw: number | null, lang = 'en') => {
  vi.stubGlobal('localStorage', { getItem: () => lang })
  return renderToStaticMarkup(
    <LanguageProvider><PowerGoalsContext.Provider value={powerGoals(limitKw)}>{node}</PowerGoalsContext.Provider></LanguageProvider>,
  )
}

it('keeps the earlier numbers for 5 kW, and follows any other limit', () => {
  expect(powerGoals(5)).toEqual({
    limitKw: 5, limitW: 5000, warnW: 4200, targetKwh: 4.9, cutForecastKwh: 4.6, cutHourlyKwh: 4.4,
    resetForecastKwh: 3.3, nearForecastKwh: 4.2, nearHourlyKwh: 4, scaleKw: 8,
  })
  expect(powerGoals(10)).toMatchObject({ limitW: 10000, targetKwh: 9.9, scaleKw: 16 })
  for (const none of [null, 0, NaN, 101]) expect(powerGoals(none)).toBeNull()
  // The order of the thresholds holds for every limit.
  for (let kw = 1; kw <= 100; kw += 0.1) {
    const g = powerGoals(Math.round(kw * 10) / 10)!
    expect(g.resetForecastKwh).toBeLessThan(g.cutHourlyKwh)
    expect(g.cutHourlyKwh).toBeLessThanOrEqual(g.cutForecastKwh)
    expect(g.targetKwh).toBeLessThan(g.limitKw)
    expect(g.scaleKw).toBeGreaterThan(g.limitKw)
  }
})

it('reads the stored choice, and keeps 5 kW where nothing could be chosen before', () => {
  expect([undefined, { limitKw: null }, { limitKw: 10 }, { limitKw: 'x' }, null].map(storedLimit)).toEqual([5, null, 10, null, null])
})

it('colors the main meter from the limit', () => {
  const tones = (limit: number | null) => [4000, 4300, 5000, 10000].map((w) => powerToneFor(w, powerGoals(limit)))
  expect(tones(5)).toEqual(['cyan', 'amber', 'rose', 'rose'])
  expect(tones(10)).toEqual(['cyan', 'cyan', 'cyan', 'rose'])
  expect(tones(null)).toEqual(['cyan', 'cyan', 'cyan', 'cyan'])
  expect(computeRemainingHourBudgetKwh(3, null).remainingKwh).toBeNull()
})

it('shows no limit on any card when none is chosen', () => {
  const start = Date.now() - 3 * 3600_000
  const points = [6000, 7000].map((value, i) => ({ ts: start + i * 3600_000, value }))
  const chart = <PowerChart totalPoints={points} tvRoomPoints={[]} hoursBack={6} onChangeHours={() => {}} loading={false} onRefresh={() => {}} />
  const guard = <EffektvaktCard hourlyForecastKwh={9} hourlyEnergyKwh={9} serviceBusy={null} onSetTemp={() => {}} onSetMode={() => {}} onToggleEffektkutt={() => {}} />
  const tariff = (limit: number | null) => (
    <ElviaCard load={async () => null} summary={computeElviaMonthlySummary([], 6, 'demo', powerGoals(limit))} />
  )
  const t = TRANSLATIONS.en
  expect(render(chart, 5)).toContain('5,000 W (limit)')
  expect(render(chart, 6)).toContain('6,000 W (limit)')
  expect(render(chart, null)).not.toContain('(limit)')
  expect(render(guard, 10)).toContain('9.2 kWh')
  expect(render(guard, null)).toContain(t.powerLimit.notChosen)
  expect(render(guard, null)).toContain(t.effektvaktReady)
  expect(render(tariff(5), 5)).toContain(t.goalLabel('4.9'))
  expect(render(tariff(10), 10)).toContain(t.goalLabel('9.9'))
  expect(render(tariff(null), null)).not.toContain('Goal')
})

it.each(['nb', 'en'] as const)('offers the tiers, no limit and another number (%s)', (lang) => {
  const show = (limit: number | null) => render(<PowerLimitPanel limitKw={limit} onChange={() => {}} />, limit, lang)
  const t = TRANSLATIONS[lang].powerLimit
  expect(show(null)).toContain('<option value="" selected="">' + t.none)
  expect(show(5)).toContain('<option value="5" selected="">5 kW')
  expect(show(7.5)).toContain('<option value="own" selected="">' + t.own)
  expect(show(7.5)).toContain('value="7.5"')
})
