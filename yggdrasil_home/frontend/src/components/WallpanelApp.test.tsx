import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppVersion, isNewer } from './WallpanelApp'
import { LanguageProvider } from '../i18n/LanguageContext'
import { TRANSLATIONS } from '../i18n/translations'

// It starts the connection to the server when it is loaded.
vi.mock('../services/serverSync', () => ({}))

afterEach(() => vi.unstubAllGlobals())

const release = { versionCode: 9, versionName: '0.10.0', size: 1, sha256: '0'.repeat(64), url: 'https://github.com/example/app.apk' }

it('compares versions by number', () => {
  expect(['0.10.0', '0.9.9', '0.9', '0.10', '1.0'].map((v) => isNewer(release.versionName, v))).toEqual([false, true, true, false, false])
})

it.each(['nb', 'en'] as const)('shows the app version of a tablet and what can be done about it (%s)', (lang) => {
  vi.stubGlobal('localStorage', { getItem: () => lang })
  const t = TRANSLATIONS[lang].wallpanel
  const show = (app?: { version: string; update: 'auto' | 'manual' | 'failed' }, updating = false) => renderToStaticMarkup(
    <LanguageProvider>
      <AppVersion release={release} changed={() => {}}
        device={{ id: 'x', name: 'Demo', createdAt: 0, seenAt: 0, connected: true, updating, app }} />
    </LanguageProvider>,
  )
  expect(show()).toBe('')
  expect(show({ version: '0.10.0', update: 'auto' })).toContain(t.newest)
  expect(show({ version: '0.10.0', update: 'auto' })).not.toContain('<button')
  expect(show({ version: '0.9.0', update: 'auto' })).toContain('<button')
  expect(show({ version: '0.9.0', update: 'auto' }, true)).toContain(t.waiting)
  expect(show({ version: '0.9.0', update: 'auto' }, true)).not.toContain('<button')
  for (const update of ['manual', 'failed'] as const) {
    expect(show({ version: '0.9.0', update })).toContain(t[update]('0.10.0'))
    expect(show({ version: '0.9.0', update })).not.toContain('<button')
  }
})
