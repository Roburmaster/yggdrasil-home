import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { LanguageProvider } from '../i18n/LanguageContext'
import type { BuiltinCardKind, DashboardCardConfig } from '../types/layout'
import { BuiltinCardForm } from './BuiltinCardForm'
import { HourUse } from './HourUse'

afterEach(() => vi.unstubAllGlobals())

const form = (kind: BuiltinCardKind, showHourUse?: boolean) => {
  vi.stubGlobal('localStorage', { getItem: () => 'nb' })
  const editing: DashboardCardConfig = { id: 'a', type: 'builtin', builtinKind: kind, width: 'half', ...(showHourUse && { showHourUse }) }
  let previewed: DashboardCardConfig | undefined
  const html = renderToStaticMarkup(
    <LanguageProvider>
      <BuiltinCardForm
        kind={kind} title="Kort" states={{}} editing={editing} initial={{ width: 'half' }} canChooseWidth={false} hasPowerSensor
        preview={card => { previewed = card; return null }} onSave={() => {}}
      />
    </LanguageProvider>,
  )
  return { previewed, pressed: /aria-pressed="(true|false)"[^>]*>Brukt denne timen</.exec(html)?.[1] }
}

describe('used this hour', () => {
  it('shows the energy, and a dash when it is not known', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'nb' })
    const show = (kwh: number | null) => renderToStaticMarkup(<LanguageProvider><HourUse kwh={kwh} locale="nb-NO" /></LanguageProvider>)
    expect(show(3.789)).toContain('3,79 kWh')
    expect(show(0)).toContain('0,00 kWh')
    expect(show(null)).toContain('—')
  })

  it.each(['power_gauge', 'power_throttle', 'forecast_gauge'] as const)('can be chosen for %s, and is off on cards from before', kind => {
    expect(form(kind).pressed).toBe('false')
    expect(form(kind).previewed).not.toHaveProperty('showHourUse')
    expect(form(kind, true).pressed).toBe('true')
    expect(form(kind, true).previewed?.showHourUse).toBe(true)
  })

  it('is not offered on other cards', () => {
    expect(form('kpi_strip').pressed).toBeUndefined()
  })
})
