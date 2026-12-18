import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { TRANSLATIONS } from '../../i18n/translations'
import RatatoskView from '../RatatoskView'
import { demoRatatosk } from '../demo'

const saveShared = vi.hoisted(() => vi.fn())
vi.mock('../../services/serverSync', () => ({ shared: {}, saveShared }))

afterEach(() => vi.unstubAllGlobals())

it.each(['nb', 'en'] as const)('renders tabs, demo note and gates tablets (%s)', lang => {
  vi.stubGlobal('localStorage', { getItem: () => lang, setItem: () => undefined })
  const r = TRANSLATIONS[lang].ratatosk
  const render = (api: Parameters<typeof RatatoskView>[0]['api'], connecting = false) => renderToStaticMarkup(
    <LanguageProvider><RatatoskView api={api} states={{}} connecting={connecting} /></LanguageProvider>
  )
  const demo = render(demoRatatosk())
  for (const label of [r.title, r.tabInbox, r.tabMap, r.tabPair, r.demoNote]) expect(demo).toContain(label)
  expect(render(null)).toContain(r.unavailable)
  expect(render(null, true)).toContain(r.waiting)
  // First visit stores a one-week baseline so old devices do not flood the inbox.
  expect(saveShared).toHaveBeenCalledWith('ratatosk', expect.objectContaining({ dismissed: [] }))
})

it('keeps nb and en Ratatosk strings in sync', () => {
  expect(Object.keys(TRANSLATIONS.en.ratatosk).sort()).toEqual(Object.keys(TRANSLATIONS.nb.ratatosk).sort())
})

it('demo network stays anonymous and pairs a device through the permit stream', async () => {
  vi.useFakeTimers()
  try {
    const api = demoRatatosk()
    const zha = await api.zhaDevices()
    expect(zha.every(d => d.ieee.startsWith('00:00:00:00:00:00:00:'))).toBe(true)
    const events: string[] = []
    const before = (await api.listDevices()).length
    const stop = await api.zhaPermit(60, undefined, e => events.push(String(e.type)))
    await vi.advanceTimersByTimeAsync(7000)
    await stop()
    expect(events).toEqual(['device_joined', 'raw_device_initialized', 'device_fully_initialized'])
    expect((await api.listDevices()).length).toBe(before + 1)
  } finally {
    vi.useRealTimers()
  }
})
