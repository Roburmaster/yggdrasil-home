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
