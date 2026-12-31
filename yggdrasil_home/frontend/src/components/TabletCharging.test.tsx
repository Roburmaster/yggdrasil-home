import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TabletCharging } from './TabletCharging'
import { LanguageProvider } from '../i18n/LanguageContext'
import { TRANSLATIONS } from '../i18n/translations'
import type { PairedDevice } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'

// It starts the connection to the server when it is loaded.
vi.mock('../services/serverSync', () => ({}))

afterEach(() => vi.unstubAllGlobals())

const entity = (entity_id: string, friendly_name: string) => ({ entity_id, state: 'on', attributes: { friendly_name } }) as unknown as HAEntityState
const states = {
  a: entity('switch.demo_plug', 'Demo plug'), b: entity('light.demo_lamp', 'Demo lamp'),
}

it.each(['nb', 'en'] as const)('shows the battery and offers only switches (%s)', (lang) => {
  vi.stubGlobal('localStorage', { getItem: () => lang })
  const t = TRANSLATIONS[lang].charging
  const show = (more: Partial<PairedDevice>) => renderToStaticMarkup(
    <LanguageProvider>
      <TabletCharging states={states} changed={() => {}}
        device={{ id: 'x', name: 'Demo', createdAt: 0, seenAt: 0, connected: true, ...more }} />
    </LanguageProvider>,
  )
  const battery = { percent: 72, plugged: true, }
  expect(show({})).toBe('')
  const open = show({ battery })
  expect(open).toContain(t.battery(72, true))
  expect(open).toContain('Demo plug')
  expect(open).not.toContain('Demo lamp')
  expect(open).toContain(t.help)
  expect(show({ battery, charging: { plug: 'switch.demo_plug' } })).toContain(t.active)
  expect(show({ battery, charging: { plug: 'switch.demo_gone' } })).toContain('switch.demo_gone ⚠')
  expect(show({ battery, charging: { plug: 'switch.demo_plug', problem: 'no-effect' } })).toContain(t.noEffect)
  expect(show({ battery, charging: { plug: 'switch.demo_plug', problem: 'unreachable' } })).toContain(t.unreachable)
})
