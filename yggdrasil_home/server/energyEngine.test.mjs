import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import {
  createEnergyEngine,
  integrateLeftRiemann,
  isValidPowerEntityId,
  parseHaPowerWatts,
} from './energyEngine.mjs'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-energy-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'yggdrasil-energy.json')
  return { dir, file }
}

test('entity validation and HA power unit normalization (W and kW)', () => {
  assert.equal(isValidPowerEntityId('sensor.demo_main_power'), true)
  assert.equal(isValidPowerEntityId('climate.demo_heater'), false)
  assert.equal(isValidPowerEntityId('sensor.UPPER'), false)
  assert.equal(isValidPowerEntityId('sensor.bad/path'), false)

  assert.equal(parseHaPowerWatts({ state: '2500', attributes: { unit_of_measurement: 'W' } }), 2500)
  assert.equal(parseHaPowerWatts({ state: '2.5', attributes: { unit_of_measurement: 'kW' } }), 2500)
  assert.equal(parseHaPowerWatts({ state: '-150', attributes: { unit_of_measurement: 'W' } }), 0)
  assert.equal(parseHaPowerWatts({ state: 'unavailable', attributes: { unit_of_measurement: 'W' } }), null)
  assert.equal(parseHaPowerWatts({ state: '12.5', attributes: { unit_of_measurement: 'kWh' } }), null)
})

test('Left Riemann sum splits hour and midnight boundaries accurately and guards outages', () => {
  // Base local time: 2026-06-15 23:58:00.000 local
  const t0 = new Date(2026, 5, 15, 23, 58, 0, 0).getTime()
  const t1 = new Date(2026, 5, 15, 23, 59, 0, 0).getTime() // +60s at 3600 W => 0.06 kWh
  const t2 = new Date(2026, 5, 16, 0, 1, 0, 0).getTime()   // +120s at 1800 W => 60s before midnight (0.03) + 60s after midnight (0.03)

  let state = {
    schemaVersion: 1,
    revision: null,
    updatedAt: null,
    sourceEntityId: '',
    hourKey: null,
    dayKey: null,
    hourlyKwh: 0,
    dailyKwh: 0,
    totalKwh: 0,
    lastPowerW: null,
    lastSampleMs: null,
    sampleCount: 0,
    gapCount: 0,
    hourlyHistory: [],
  }

  // First sample establishes left endpoint 3600 W
  let res = integrateLeftRiemann(state, { entityId: 'sensor.demo_power', powerW: 3600, timestampMs: t0 })
  assert.equal(res.ok, true)
  state = res.state
  assert.equal(state.hourlyKwh, 0)
  assert.equal(state.totalKwh, 0)

  // +60s using left power 3600 W => 3.6 kW * (60/3600) h = 0.06 kWh, new power 1800 W
  res = integrateLeftRiemann(state, { entityId: 'sensor.demo_power', powerW: 1800, timestampMs: t1 })
  assert.equal(res.ok, true)
  state = res.state
  assert.equal(state.hourlyKwh, 0.06)
  assert.equal(state.dailyKwh, 0.06)
  assert.equal(state.totalKwh, 0.06)

  // Cross midnight with left power 1800 W: 60s in hour 23 (0.03 kWh -> hour 23 total 0.09 kWh) + 60s in hour 00 (0.03 kWh)
  res = integrateLeftRiemann(state, { entityId: 'sensor.demo_power', powerW: 1000, timestampMs: t2 })
  assert.equal(res.ok, true)
  assert.equal(res.rolledOver, true)
  state = res.state
  assert.equal(state.hourlyHistory.length, 1)
  assert.equal(state.hourlyHistory[0].kwh, 0.09)
  assert.equal(state.hourlyKwh, 0.03)
  assert.equal(state.dailyKwh, 0.03)
  assert.equal(state.totalKwh, 0.12)

  // Backwards timestamp is ignored safely
  const back = integrateLeftRiemann(state, { entityId: 'sensor.demo_power', powerW: 5000, timestampMs: t1 })
  assert.equal(back.ok, true)
  assert.equal(back.ignored, true)
  assert.equal(back.state.totalKwh, 0.12)

  // Long outage gap (> 15 min) does not extrapolate stale power, archives previous hour cleanly
  const t3 = new Date(2026, 5, 16, 2, 10, 0, 0).getTime()
  res = integrateLeftRiemann(state, { entityId: 'sensor.demo_power', powerW: 2000, timestampMs: t3 })
  assert.equal(res.ok, true)
  state = res.state
  assert.equal(state.gapCount, 1)
  assert.equal(state.totalKwh, 0.12)
  assert.equal(state.hourlyKwh, 0)
  assert.equal(state.hourlyHistory.length, 2)
  assert.equal(state.hourlyHistory[1].kwh, 0.03)

  // Switching to a different power meter resets accumulators cleanly
  res = integrateLeftRiemann(state, { entityId: 'sensor.other_meter', powerW: 500, timestampMs: t3 + 10000 })
  assert.equal(res.ok, true)
  assert.equal(res.state.sourceEntityId, 'sensor.other_meter')
  assert.equal(res.state.totalKwh, 0)
  assert.equal(res.state.hourlyHistory.length, 0)
})

test('energy engine persists atomically, enforces revisions, and fails closed on corrupt or missing files', async t => {
  const { file } = await fixture(t)
  let fakeNow = new Date(2026, 5, 15, 12, 0, 0, 0).getTime()
  const engine = createEnergyEngine(file, { persistIntervalMs: 0, now: () => fakeNow })

  // Fresh install starts empty
  const initial = await engine.read()
  assert.equal(initial.revision, null)
  assert.equal(initial.totalKwh, 0)

  // Revision check on configure
  assert.equal(await engine.configure({ sourceEntityId: 'sensor.demo_power' }), 428)
  const cfg = await engine.configure({ sourceEntityId: 'sensor.demo_power', revision: null })
  assert.equal(cfg.ok, true)
  assert.equal(await engine.configure({ sourceEntityId: 'sensor.demo_power', revision: null }), 409)
  assert.equal(await engine.configure({ sourceEntityId: 'invalid.entity', revision: cfg.revision }), 400)

  // Record 2 samples (3600 W for 10 minutes => 0.6 kWh)
  await engine.recordSample({ entityId: 'sensor.demo_power', powerW: 3600, timestampMs: fakeNow })
  fakeNow += 10 * 60 * 1000
  const r2 = await engine.recordSample({ entityId: 'sensor.demo_power', powerW: 1200, timestampMs: fakeNow })
  assert.equal(r2.ok, true)
  assert.equal(r2.state.hourlyKwh, 0.6)
  assert.equal(r2.state.totalKwh, 0.6)

  // Reload from disk in a new engine instance (simulates add-on restart)
  const reloaded = createEnergyEngine(file, { persistIntervalMs: 0, now: () => fakeNow })
  const stateAfterRestart = await reloaded.read()
  assert.equal(stateAfterRestart.totalKwh, 0.6)
  assert.equal(stateAfterRestart.sourceEntityId, 'sensor.demo_power')

  // Corrupt JSON must fail closed on read, recordSample, verify, and reset without overwriting
  await writeFile(file, '{broken')
  await assert.rejects(reloaded.read())
  await assert.rejects(reloaded.verify())
  await assert.rejects(reloaded.recordSample({ entityId: 'sensor.demo_power', powerW: 1000, timestampMs: fakeNow + 5000 }))
  await assert.rejects(reloaded.reset())
  assert.equal(await readFile(file, 'utf8'), '{broken')

  // Repair file -> verify recovery -> delete externally -> unexpected ENOENT fails closed
  await writeFile(file, JSON.stringify(stateAfterRestart))
  assert.equal((await reloaded.read()).totalKwh, 0.6)
  await rm(file)
  await assert.rejects(reloaded.read(), { code: 'ENOENT' })
})

test('HTTP /api/energy endpoints enforce auth, client-push integration, and fail-closed factory reset', async t => {
  const { dir } = await fixture(t)
  const energyFile = join(dir, 'yggdrasil-energy.json')

  // 1. Production mode rejects unauthenticated calls
  const prod = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: '',
      HA_TOKEN: '',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'production',
      PORT: '0',
      DATA_DIR: dir,
    },
  })
  try {
    const [msg] = await Promise.race([
      once(prod.stdout, 'data'),
      once(prod, 'exit').then(() => { throw new Error('Prod server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = `http://127.0.0.1:${port}`
    assert.equal((await fetch(`${base}/api/energy`)).status, 401)
    assert.equal((await fetch(`${base}/api/energy/sample`, { method: 'POST' })).status, 401)
    assert.equal((await fetch(`${base}/api/energy/reset`, { method: 'POST' })).status, 401)
  } finally {
    prod.kill()
    await once(prod, 'exit')
  }

  // 2. Development mode (client_push) full flow + fail-closed reset
  const dev = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: '',
      HA_TOKEN: '',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'development',
      PORT: '0',
      DATA_DIR: dir,
      ENERGY_PERSIST_MS: '0',
    },
  })
  try {
    const [msg] = await Promise.race([
      once(dev.stdout, 'data'),
      once(dev, 'exit').then(() => { throw new Error('Dev server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = `http://127.0.0.1:${port}`

    const res0 = await fetch(`${base}/api/energy`)
    assert.equal(res0.status, 200)
    assert.equal(res0.headers.get('cache-control'), 'no-store')
    const init = await res0.json()
    assert.equal(init.collector.collectorMode, 'client_push')
    assert.equal(init.totalKwh, 0)

    const now = Date.now()
    const s1 = await fetch(`${base}/api/energy/sample`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityId: 'sensor.demo_power', powerW: 3600, timestampMs: now - 60_000 }),
    })
    assert.equal(s1.status, 200)

    const s2 = await fetch(`${base}/api/energy/sample`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityId: 'sensor.demo_power', powerW: 1800, timestampMs: now }),
    })
    assert.equal(s2.status, 200)
    const after = await s2.json()
    assert.equal(after.totalKwh, 0.06)

    // /api/energy/reset requires confirm: true and clears healthy energy state
    assert.equal(
      (await fetch(`${base}/api/energy/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })).status,
      400
    )
    assert.equal(
      (await fetch(`${base}/api/energy/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })).status,
      200
    )
    const afterReset = await (await fetch(`${base}/api/energy`)).json()
    assert.equal(afterReset.totalKwh, 0)

    // Re-seed one sample so seenFile is true, then corrupt energy file to verify fail-closed 503
    assert.equal(
      (await fetch(`${base}/api/energy/sample`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityId: 'sensor.demo_power', powerW: 1000, timestampMs: now }),
      })).status,
      200
    )

    // Corrupt energy file must fail closed on /api/energy, /api/energy/reset, AND /api/storage/reset
    await writeFile(energyFile, '{corrupt')
    assert.equal((await fetch(`${base}/api/energy`)).status, 503)
    assert.equal(
      (await fetch(`${base}/api/energy/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })).status,
      503
    )
    assert.equal(
      (await fetch(`${base}/api/storage/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })).status,
      503
    )

    // Remove corrupt file and verify clean reset
    await rm(energyFile)
    const resetRes = await fetch(`${base}/api/storage/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    })
    // Expected 503 because seenFile was true and file was externally removed (fail-closed)
    assert.equal(resetRes.status, 503)
  } finally {
    dev.kill()
    await once(dev, 'exit')
  }
})

test('background server_ha collector integrates upstream HA state_changed and rejects HTTP sample spoofing', async t => {
  const { dir } = await fixture(t)

  // Pre-seed storage bindings with a generic power sensor
  await writeFile(
    join(dir, 'yggdrasil-state.json'),
    JSON.stringify({ bindings: { totalPower: 'sensor.demo_main_power', totalEnergyKwh: 'sensor.demo_energy' } })
  )

  // Start mock HA WebSocket server
  const mockHaHttp = http.createServer()
  const mockHaWss = new WebSocketServer({ noServer: true })
  mockHaHttp.on('upgrade', (req, socket, head) => {
    if (req.url === '/api/websocket') {
      mockHaWss.handleUpgrade(req, socket, head, ws => mockHaWss.emit('connection', ws))
    } else {
      socket.destroy()
    }
  })
  await new Promise(resolve => mockHaHttp.listen(0, '127.0.0.1', resolve))
  const haPort = mockHaHttp.address().port
  t.after(() => {
    mockHaWss.close()
    mockHaHttp.close()
  })

  let haClientWs = null
  let subId = null
  const subscribedReady = new Promise(resolve => {
    mockHaWss.on('connection', ws => {
      haClientWs = ws
      ws.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.12.2' }))
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'auth') {
          ws.send(JSON.stringify({ type: 'auth_ok', ha_version: '2026.12.2' }))
        } else if (msg.type === 'recorder/statistics_during_period') {
          const hour = Math.floor(Date.now()/3600000)*3600000 - 3600000
          ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true,
            result: { 'sensor.demo_energy': [{ start: hour, change: 2400 }] } }))
        } else if (msg.type === 'get_states') {
          ws.send(JSON.stringify({
            id: msg.id,
            type: 'result',
            success: true,
            result: [
              { entity_id: "sensor.demo_energy", attributes: { unit_of_measurement: "Wh" } },
              {
                entity_id: 'sensor.demo_main_power',
                state: '3.6',
                attributes: { unit_of_measurement: 'kW' },
                last_updated: new Date(Date.now() - 2000).toISOString(),
              },
            ],
          }))
        } else if (msg.type === 'subscribe_events') {
          subId = msg.id
          ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: null }))
          resolve()
        }
      })
    })
  })

  const child = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: `http://127.0.0.1:${haPort}`,
      HA_TOKEN: 'demo-test-token-only',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'development',
      PORT: '0',
      DATA_DIR: dir,
      ENERGY_PERSIST_MS: '0',
    },
  })
  try {
    const [msg] = await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => { throw new Error('Server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = `http://127.0.0.1:${port}`

    await subscribedReady

    // Wait briefly for initial get_states sample to be recorded, then push a state_changed event 10s later
    await new Promise(r => setTimeout(r, 150))
    haClientWs.send(JSON.stringify({
      id: subId,
      type: 'event',
      event: {
        event_type: 'state_changed',
        data: {
          entity_id: 'sensor.demo_main_power',
          new_state: {
            entity_id: 'sensor.demo_main_power',
            state: '1800',
            attributes: { unit_of_measurement: 'W' },
            last_updated: new Date(Date.now() + 8000).toISOString(),
          },
        },
      },
    }))

    await new Promise(r => setTimeout(r, 150))
    const energyRes = await fetch(`${base}/api/energy`)
    assert.equal(energyRes.status, 200)
    const snapshot = await energyRes.json()
    assert.equal(snapshot.collector.collectorMode, 'server_ha')
    assert.equal(snapshot.collector.connected, true)
    assert.equal(snapshot.sourceEntityId, 'sensor.demo_main_power')
    assert.ok(snapshot.sampleCount >= 2)
    assert.ok(snapshot.totalKwh > 0.008 && snapshot.totalKwh < 0.015)

    const url = base + '/api/archive/history?span=3600000&from=' + (Date.now() - 7200000) + '&until=' + Date.now()
    const { rows } = await (await fetch(url)).json()
    assert.equal(rows.find(row => row.method === 'recorder')?.kwh, 2.4)
    // Client HTTP sample spoofing MUST be rejected with 409 when server_ha collector is active
    const spoof = await fetch(`${base}/api/energy/sample`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityId: 'sensor.demo_main_power', powerW: 9999 }),
    })
    assert.equal(spoof.status, 409)
  } finally {
    child.kill()
    await once(child, 'exit')
  }
})
