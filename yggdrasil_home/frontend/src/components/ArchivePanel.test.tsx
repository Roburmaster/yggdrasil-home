import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import ArchivePanel from './ArchivePanel'
import { LanguageProvider } from '../i18n/LanguageContext'
import { TRANSLATIONS } from '../i18n/translations'

afterEach(() => vi.unstubAllGlobals())

it.each(['nb', 'en'] as const)('shows Mímir controls, import/restore and gates HA backup (%s)', lang => {
  vi.stubGlobal('localStorage', { getItem: () => lang })
  const a = TRANSLATIONS[lang].archive
  const render = (start?: () => Promise<void>) => renderToStaticMarkup(
    <LanguageProvider><ArchivePanel states={{}} start={start} /></LanguageProvider>
  )
  const offline = render()
  for (const label of [a.title, a.full, a.create, a.importRestore, a.usage, a.eventsTitle, a.haOpenSettings]) {
    expect(offline).toContain(label)
  }
  expect(offline.indexOf(a.create)).toBeLessThan(offline.indexOf('<details'))
  expect(offline).not.toContain(a.start)
  const start = vi.fn(async () => {})
  expect(render(start)).toContain(a.start)
  expect(start).not.toHaveBeenCalled()
})
