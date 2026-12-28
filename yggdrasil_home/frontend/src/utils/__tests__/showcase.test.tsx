import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ShowcaseCard from '../../components/showcase'
import type { ShowcaseContext } from '../../components/showcase/parts'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { createInitialDemoStates } from '../../services/demoData'
import type { HAEntityState } from '../../types/ha'
import {
  angleRatio, areaEntities, clock, coverInfo, demoShowcaseService, mediaInfo, moonPhase, parseForecast, polar,
  showcaseStyleFor, sunPosition, wheelColor, wheelPoint,
} from '../showcase'

vi.mock('../../services/serverSync', () => ({ canControl: () => true }))

const entity = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HAEntityState =>
  ({ entity_id, state, attributes, last_changed: '', last_updated: '' })

describe('ring and wheel', () => {
  it('reads back the position it draws', () => {
    for (const ratio of [0, 0.25, 0.5, 0.99]) {
      const [x, y] = polar(0, 100, ratio)
      expect(angleRatio(x, y)).toBeCloseTo(ratio)
    }
    expect(angleRatio(10, 100)).toBe(1)
    expect(angleRatio(-10, 100)).toBe(0)
  })

  it('maps the wheel to hue and saturation and back', () => {
    expect(wheelColor(0, -50, 100)).toEqual([0, 50])
    expect(wheelColor(100, 0, 100)).toEqual([90, 100])
    expect(wheelColor(-300, 0, 100)).toEqual([270, 100])
    const [x, y] = wheelPoint([90, 100])
    expect([Math.round(x), Math.round(y)]).toEqual([100, 50])
  })
})

it('reads covers with and without a position', () => {
  expect(coverInfo(entity('cover.a', 'closed'))).toMatchObject({ position: 0, hasPosition: false, look: 'blind' })
  expect(coverInfo(entity('cover.a', 'open', { device_class: 'garage' }))).toMatchObject({ position: 100, look: 'door' })
  expect(coverInfo(entity('cover.a', 'opening', { current_position: 40, supported_features: 15 })))
    .toMatchObject({ position: 40, moving: 1, canPosition: true, canStop: true, canTilt: false })
  expect(coverInfo(undefined)).toMatchObject({ available: false, position: null })
})

it('advances the media position only while playing, and never past the end', () => {
  const player = (state: string) => entity('media_player.a', state, {
    media_duration: 100, media_position: 90, media_position_updated_at: '2026-01-01T00:00:00Z',
  })
  const now = Date.parse('2026-01-01T00:00:05Z')
  expect(mediaInfo(player('playing'), now).position).toBe(95)
  expect(mediaInfo(player('paused'), now).position).toBe(90)
  expect(mediaInfo(player('playing'), now + 60000).position).toBe(100)
  expect([clock(65), clock(3725)]).toEqual(['1:05', '1:02:05'])
})

it('knows the moon and the sun', () => {
  expect(moonPhase(Date.UTC(2024, 3, 8, 18, 21))).toSatisfy((phase: number) => phase < 0.03 || phase > 0.97) // Solar eclipse
  expect(moonPhase(Date.UTC(2025, 2, 14, 6, 55))).toBeCloseTo(0.5, 1) // Lunar eclipse
  const sun = { 'sun.sun': entity('sun.sun', 'above_horizon', { elevation: 12, azimuth: 180 }) }
  const now = new Date(2026, 5, 1, 13).getTime()
  expect(sunPosition(sun, now, now)).toEqual({ elevation: 12, across: 0.5 })
  expect(sunPosition(sun, now + 12 * 3600000, now).elevation).toBeLessThan(0)
  expect(sunPosition({}, now, now).elevation).toBeGreaterThan(0)
})

it('ignores broken forecasts', () => {
  expect(parseForecast(null)).toEqual([])
  expect(parseForecast({ forecast: null })).toEqual([])
  expect(parseForecast({ forecast: [{ datetime: 'x' }, { datetime: '2026-01-01T00:00:00Z', condition: 'sunny', temperature: 3 }] }))
    .toEqual([{ time: Date.UTC(2026, 0, 1), condition: 'sunny', temperature: 3, low: null, rain: null, chance: null }])
})

it('fills a room from its area, without disabled or diagnostic entities', () => {
  const states = Object.fromEntries([
    entity('sensor.a_temperature', '20', { device_class: 'temperature' }), entity('sensor.a_signal', '80', { device_class: 'signal_strength' }),
    entity('light.a', 'on'), entity('light.b', 'on'), entity('light.other', 'on'), entity('lock.a', 'locked'),
  ].map(item => [item.entity_id, item]))
  const structure = {
    floors: [], areas: [], devices: [{ id: 'd', area_id: 'room' }],
    entities: [
      { entity_id: 'sensor.a_temperature', device_id: 'd' }, { entity_id: 'sensor.a_signal', device_id: 'd' },
      { entity_id: 'light.a', area_id: 'room' }, { entity_id: 'light.b', area_id: 'room', disabled_by: 'user' },
      { entity_id: 'light.other', device_id: 'd', area_id: 'elsewhere' }, { entity_id: 'lock.a', area_id: 'room' },
    ],
  }
  expect(areaEntities('room', structure, states)).toEqual(['light.a', 'sensor.a_temperature'])
})

it('simulates covers and players in demo mode', () => {
  const cover = entity('cover.a', 'open', { current_position: 60 })
  expect(demoShowcaseService(cover, 'close_cover', {})).toMatchObject({ state: 'closed', attributes: { current_position: 0 } })
  expect(demoShowcaseService(entity('light.a', 'on'), 'toggle', {})).toBeNull()
})

describe('cards', () => {
  const demo = createInitialDemoStates()
  const render = (states: Record<string, HAEntityState>, ids: string[], room = false) => {
    const context: ShowcaseContext = {
      states, nowMs: Date.now(), serviceBusy: null, loadHistory: async () => ({}), subscribeForecast: () => () => {}, assetUrl: () => null, onCallService: () => {},
    }
    return renderToStaticMarkup(
      <LanguageProvider>
        <ShowcaseCard context={context} card={{ id: 'x', type: 'entity', width: 'half', entityId: ids[0], extraEntityIds: ids.slice(1), entityStyle: room ? 'room' : 'orbit' }} />
      </LanguageProvider>
    )
  }
  const ids = Object.keys(demo).filter(id => showcaseStyleFor(id, demo[id]))

  it.each(ids)('%s renders with data, without attributes, unavailable and missing', id => {
    const name = String(demo[id].attributes.friendly_name)
    expect(render(demo, [id])).toContain(name)
    for (const states of [{ [id]: { ...demo[id], attributes: {} } }, { [id]: { ...demo[id], state: 'unavailable', attributes: {} } }, {}]) {
      const html = render(states, [id])
      expect(html).toContain(id)
      expect(html).not.toMatch(/NaN|undefined|Infinity/)
    }
  })

  it('renders a whole room, and one where everything is gone', () => {
    expect(render(demo, ids, true)).not.toMatch(/NaN|undefined/)
    expect(render({}, ids, true)).not.toMatch(/NaN|undefined/)
  })

  it('never opens a garage door with a single tap', () => {
    expect(render(demo, ['cover.demo_garage'])).toMatch(/Hold inne|Press and hold/)
    expect(render(demo, ['cover.demo_blinds'])).not.toMatch(/Hold inne|Press and hold/)
  })
})
