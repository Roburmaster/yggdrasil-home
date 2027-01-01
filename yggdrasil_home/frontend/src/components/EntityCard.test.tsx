import { expect, it, vi } from 'vitest'

vi.mock('../services/serverSync', () => ({ canControl: () => true }))

import { sameCard } from './EntityCard'

const entity = (entity_id: string, state = '1') => ({ entity_id, state, attributes: {}, last_changed: '', last_updated: '' })
const call = async () => {}
const loadHistory = async () => ({})
const assetUrl = (path: string) => path
const subscribeForecast = () => () => {}
const props = (entityId: string, states: Record<string, ReturnType<typeof entity>>, nowMs: number) => ({
  card: cards[entityId] ??= { id: entityId, type: 'entity' as const, entityId, width: 'half' as const },
  states, nowMs, loadHistory, serviceBusy: null, onCallService: call,
  showcase: { states, nowMs, serviceBusy: null, loadHistory, subscribeForecast, assetUrl, onCallService: call },
})
const cards: Record<string, { id: string; type: 'entity'; entityId: string; width: 'half' }> = {}

it('draws a card again only when its own device changes, or every ten seconds', () => {
  const own = entity('sensor.a')
  const before = props('sensor.a', { 'sensor.a': own, 'sensor.b': entity('sensor.b') }, 20_000)
  expect(sameCard(before, props('sensor.a', { 'sensor.a': own, 'sensor.b': entity('sensor.b', '2') }, 21_000))).toBe(true)
  expect(sameCard(before, props('sensor.a', { 'sensor.a': entity('sensor.a', '2') }, 21_000))).toBe(false)
  expect(sameCard(before, props('sensor.a', { 'sensor.a': own }, 30_000))).toBe(false)
})

it('lets a media player count the seconds', () => {
  const states = { 'media_player.a': entity('media_player.a') }
  expect(sameCard(props('media_player.a', states, 20_000), props('media_player.a', states, 21_000))).toBe(false)
})
