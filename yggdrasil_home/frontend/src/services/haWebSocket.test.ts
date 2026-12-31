import { afterEach, expect, it, vi } from 'vitest'
import { HAWebSocketClient } from './haWebSocket'

// serverSync registers a beforeunload handler when it is imported.
vi.hoisted(() => {
  Object.assign(globalThis, { window: { addEventListener: () => undefined, location: { pathname: '/' } } })
})

class FakeSocket {
  static OPEN = 1
  static last: FakeSocket
  readyState = 1
  sent: Array<Record<string, unknown>> = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { FakeSocket.last = this }
  send(text: string) { this.sent.push(JSON.parse(text)) }
  close() { this.readyState = 3 }
  receive(msg: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

afterEach(() => vi.unstubAllGlobals())

it('routes subscription events by id and unsubscribes once', async () => {
  vi.stubGlobal('WebSocket', FakeSocket)
  const client = new HAWebSocketClient('ws://ha.test/api/websocket', 'token', {
    onStatusChange: () => undefined, onInitialStates: () => undefined, onStateChanged: () => undefined,
  })
  client.connect()
  const ws = FakeSocket.last
  const events: unknown[] = []
  const pending = client.permitZhaJoin(60, '00:00:00:00:00:00:00:02', e => events.push(e))
  const request = ws.sent.at(-1)!
  expect(request).toMatchObject({ type: 'zha/devices/permit', duration: 60, ieee: '00:00:00:00:00:00:00:02' })
  ws.receive({ id: request.id, type: 'event', event: { type: 'device_joined', device_info: { ieee: 'x' } } })
  ws.receive({ id: request.id, type: 'result', success: true, result: null })
  const stop = await pending
  expect(events).toEqual([{ type: 'device_joined', device_info: { ieee: 'x' } }])
  const stopping = stop()
  const unsubscribe = ws.sent.at(-1)!
  expect(unsubscribe).toMatchObject({ type: 'unsubscribe_events', subscription: request.id })
  ws.receive({ id: unsubscribe.id, type: 'result', success: true, result: null })
  await stopping
  ws.receive({ id: request.id, type: 'event', event: { type: 'late' } })
  expect(events).toHaveLength(1)
  const count = ws.sent.length
  await stop()
  expect(ws.sent.length).toBe(count)
  client.disconnect()
})

it('rejects a refused subscription and forgets it', async () => {
  vi.stubGlobal('WebSocket', FakeSocket)
  const client = new HAWebSocketClient('ws://ha.test/api/websocket', 'token', {
    onStatusChange: () => undefined, onInitialStates: () => undefined, onStateChanged: () => undefined,
  })
  client.connect()
  const ws = FakeSocket.last
  const events: unknown[] = []
  const pending = client.subscribe({ type: 'subscribe_events', event_type: 'device_registry_updated' }, e => events.push(e))
  const id = ws.sent.at(-1)!.id
  ws.receive({ id, type: 'result', success: false, error: { code: 'unknown_command', message: 'Unknown command.' } })
  await expect(pending).rejects.toThrow('Unknown command.')
  ws.receive({ id, type: 'event', event: {} })
  expect(events).toHaveLength(0)
  client.disconnect()
})

it('shows only the newest states after the page has slept', async () => {
  vi.useFakeTimers()
  Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout })
  vi.stubGlobal('WebSocket', FakeSocket)
  const seen: string[] = []
  let caughtUp = 0
  const client = new HAWebSocketClient('ws://ha.test/api/websocket', 'token', {
    onStatusChange: () => undefined, onInitialStates: () => undefined,
    onStateChanged: (id, state) => seen.push(id + '=' + (state?.state ?? 'gone')), onCaughtUp: () => { caughtUp++ },
  })
  const settle = () => vi.advanceTimersByTimeAsync(0)
  client.connect()
  const ws = FakeSocket.last
  ws.receive({ type: 'auth_ok' })
  await settle()
  ws.receive({ id: ws.sent.at(-1)!.id, type: 'result', success: true, result: [] })
  await settle()
  const id = ws.sent.at(-1)!.id
  ws.receive({ id, type: 'result', success: true, result: null })
  const change = (entity_id: string, state: string | null) => ws.receive({
    id, type: 'event', event: { data: { entity_id, new_state: state === null ? null : { entity_id, state } } },
  })

  // Awake, however long: every change is shown.
  await vi.advanceTimersByTimeAsync(20_000)
  change('sensor.power', '1')
  change('sensor.power', '2')
  expect(seen.splice(0)).toEqual(['sensor.power=1', 'sensor.power=2'])

  // Asleep for ten minutes: the clock moves, but no timer runs.
  vi.setSystemTime(Date.now() + 600_000)
  for (let i = 0; i < 500; i++) change('sensor.power', String(i))
  change('light.hall', 'on')
  change('light.gone', null)
  await vi.advanceTimersByTimeAsync(1000)
  expect(seen).toEqual([])
  const answer = () => ws.receive({ id: ws.sent.filter(m => m.type === 'ping').at(-1)!.id, type: 'pong' })
  // The first answer took a second, so more readings are on their way.
  answer()
  change('sensor.power', '500')
  expect(seen).toEqual([])
  answer()
  expect(seen.splice(0)).toEqual(['sensor.power=500', 'light.hall=on', 'light.gone=gone'])
  expect(caughtUp).toBe(1)
  change('sensor.power', '7')
  expect(seen.splice(0)).toEqual(['sensor.power=7'])

  // No answer to the ping: carry on when the messages stop.
  vi.setSystemTime(Date.now() + 600_000)
  change('sensor.power', '8')
  await vi.advanceTimersByTimeAsync(5000)
  expect(seen).toEqual(['sensor.power=8'])
  client.disconnect()
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})
