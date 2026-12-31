import test from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAccess } from './access.mjs'
import { createStorage } from './storage.mjs'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'yggdrasil-state.json')
  return { dir, file, store: createStorage(file) }
}

test('only Supervisor can issue codes, paired sessions cover HTTP and WebSocket', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const access = createAccess(true, async id => id === 'demo-admin')
  const req = { socket: { remoteAddress: '127.0.0.1', encrypted: true }, headers: { host: 'localhost:8099' } }
  const ingress = id => ({ headers: { 'x-remote-user-id': id }, socket: { remoteAddress: '172.30.32.2' } })
  const admin = ingress('demo-admin')
  assert.equal(access.trusted(admin), false, 'not admin before the user is identified')
  await access.identify(admin)
  assert.equal(access.trusted(admin), true)
  const member = ingress('demo-user')
  await access.identify(member)
  assert.equal(access.trusted(member), false)
  assert.equal(access.authorized(member), true)
  // The user header is worthless on any other socket.
  const spoofed = { ...admin, socket: { remoteAddress: '172.30.32.3' } }
  await access.identify(spoofed)
  assert.equal(access.trusted(spoofed), false)
  assert.equal(access.authorized(spoofed), false)
  assert.equal(access.trusted(req), false)
  assert.equal(access.authorized(req), false)
  const expired = access.issue()
  t.mock.timers.tick(300001)
  assert.equal(access.redeem(expired), null)
  const locked = access.issue()
  for (let i = 0; i < 5; i++) assert.equal(access.redeem('invalid'), null)
  assert.equal(access.redeem(locked), null)
  const code = access.issue()
  const session = access.redeem(code)
  assert.ok(session)
  assert.equal(access.redeem(code), null)
  req.headers['x-yggdrasil-session'] = session
  assert.equal(access.authorized(req), true)
  req.headers.upgrade = 'websocket'
  assert.equal(access.authorized(req), false)
  req.headers['sec-websocket-protocol'] = session
  assert.equal(access.authorized(req), true)
  req.headers.origin = 'https://example.org'
  assert.equal(access.authorized(req), false)
  req.headers.origin = 'https://localhost:8099'
  assert.equal(access.authorized(req), true)
  assert.equal(access.authorized({ ...req, socket: { remoteAddress: '127.0.0.1' } }), false)
  t.mock.timers.tick(86400001)
  assert.equal(access.authorized(req), false)
})

test('independent updates merge and stale revisions never replace newer edits', async t => {
  const { store, file } = await fixture(t)
  await writeFile(file, JSON.stringify({ lang: 'nb' }))
  const [a, b, c] = await Promise.all([
    store.write({ lang: 'en', revisions: { lang: null } }),
    store.write({ bindings: { totalPower: '' }, revisions: { bindings: null } }),
    store.write({ lang: 'nb', revisions: { lang: null } }),
  ])
  assert.ok(a.ok && b.ok)
  assert.equal(c, 409)
  assert.equal(await store.write({ lang: 'nb' }), 428)
  assert.equal(await store.write({ layout: {}, revisions: { layout: null } }), 400)
  assert.equal((await store.read()).lang, 'en')
  assert.ok((await store.write({ lang: 'nb', revisions: a.revisions })).ok)
  assert.deepEqual((await store.read()).bindings, { totalPower: '' })
})

test('Ratatosk inbox state is validated before it is stored', async t => {
  const { store } = await fixture(t)
  const ok = await store.write({ ratatosk: { acknowledgedAt: 1700000000.5, dismissed: ['abc'] }, revisions: { ratatosk: null } })
  assert.ok(ok.ok)
  for (const bad of [
    { acknowledgedAt: -1, dismissed: [] },
    { acknowledgedAt: 'now', dismissed: [] },
    { acknowledgedAt: 1, dismissed: [42] },
    { acknowledgedAt: 1, dismissed: Array(501).fill('x') },
    { acknowledgedAt: 1, dismissed: ['x'.repeat(129)] },
    { acknowledgedAt: 1, dismissed: [], extra: true },
    { acknowledgedAt: 1 },
  ]) {
    assert.equal(await store.write({ ratatosk: bad, revisions: { ratatosk: ok.revisions.ratatosk } }), 400, JSON.stringify(bad).slice(0, 80))
  }
  assert.deepEqual((await store.read()).ratatosk, { acknowledgedAt: 1700000000.5, dismissed: ['abc'] })
})

test('Theme configuration is validated before it is stored', async t => {
  const { store } = await fixture(t)
  const valid = {
    preset: 'luxury',
    surface: 'luxury',
    backdrop: 'bronze',
    palette: 'luxury',
    typography: 'serif',
    meterStyle: 'classic',
    heaterStyle: 'luxury',
    accentHex: '#d4af77',
  }
  const ok = await store.write({ theme: valid, revisions: { theme: null } })
  assert.ok(ok.ok)
  for (const bad of [
    { ...valid, preset: 'neon' },
    { ...valid, surface: 'glass' },
    { ...valid, backdrop: 'stars' },
    { ...valid, palette: 'gold' },
    { ...valid, typography: 'comic' },
    { ...valid, meterStyle: 'dial' },
    { ...valid, heaterStyle: 'flame' },
    { ...valid, accentHex: 'red' },
    { ...valid, accentHex: '#fff' },
    { ...valid, extra: true },
  ]) {
    assert.equal(await store.write({ theme: bad, revisions: { theme: ok.revisions.theme } }), 400, JSON.stringify(bad))
  }
  assert.deepEqual((await store.read()).theme, valid)
})

test('read failures block writes and the queue recovers after repair', async t => {
  const { store, file } = await fixture(t)
  const patch = { lang: 'en', revisions: { lang: null } }
  for (const data of ['{', 'null', '{}', '{"layout":{}}', '{"floorplan":{"floors":[]}}']) {
    await writeFile(file, data)
    await assert.rejects(store.read())
    await assert.rejects(store.write(patch))
    assert.equal(await readFile(file, 'utf8'), data)
  }
  await writeFile(file, '{"lang":"nb"}')
  assert.ok((await store.write(patch)).ok)
  await rm(file)
  await assert.rejects(store.write({ bindings: {}, revisions: { bindings: null } }), { code: 'ENOENT' })
})

test('power limit: none in new installations, unchanged in earlier ones, and checked', async t => {
  const { store, file } = await fixture(t)
  const first = await store.write({ lang: 'en', revisions: { lang: null } })
  assert.deepEqual((await store.read()).powerLimit, { limitKw: null })
  for (const bad of [null, 5, {}, { limitKw: 0 }, { limitKw: 101 }, { limitKw: '5' }, { limitKw: 5, more: 1 }]) {
    assert.equal(await store.write({ powerLimit: bad, revisions: { powerLimit: null } }), 400)
  }
  assert.ok((await store.write({ powerLimit: { limitKw: 7.5 }, revisions: { powerLimit: null } })).ok)
  assert.deepEqual((await store.read()).powerLimit, { limitKw: 7.5 })
  // A file from before the limit could be chosen says nothing about it, and still does after a write.
  await writeFile(file, JSON.stringify({ lang: 'en', updatedAt: '2026-01-01T00:00:00.000Z', revisions: first.revisions }))
  assert.ok((await store.write({ lang: 'nb', revisions: first.revisions })).ok)
  assert.equal((await store.read()).powerLimit, undefined)
})

test('explicit reset clears healthy state, blocks stale writes and fails closed on corrupt state', async t => {
  const { store, file } = await fixture(t)
  const first = await store.write({ lang: 'en', revisions: { lang: null } })
  assert.ok(first.ok)
  assert.deepEqual(await store.reset(), { ok: true })
  assert.deepEqual(await store.read(), { updatedAt: null, revisions: {} })
  // Stale client still holding pre-reset revision cannot overwrite fresh install
  assert.equal(await store.write({ lang: 'nb', revisions: first.revisions }), 409)
  // Corrupt file must fail closed even on explicit reset
  await writeFile(file, '{')
  await assert.rejects(store.reset())
  assert.equal(await readFile(file, 'utf8'), '{')
})

test('live loopback server with isolated data and no HA credentials', async t => {
  const { dir, file } = await fixture(t)
  for (const mode of ['development', 'production']) {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
      windowsHide: true,
      env: { ...process.env, HA_URL: '', HA_TOKEN: '', SUPERVISOR_TOKEN: '',
        NODE_ENV: mode, PORT: mode === 'production' ? '0' : process.env.YGG_TEST_PORT ?? '8099', DATA_DIR: dir },
    })
    child.stderr.pipe(process.stderr)
    try {
      const [message] = await Promise.race([
        once(child.stdout, 'data'),
        once(child, 'exit').then(() => { throw new Error('Server failed to start. Check the test port.') }),
      ])
      const port = message.toString().match(/Listening on port (\d+)/)[1]
      const base = 'http://127.0.0.1:' + port
      const status = mode === 'development' ? 200 : 401
      assert.equal((await fetch(base + '/')).status, status)
      for (const path of ['/api/info', '/api/storage', '/api/archive/status']) {
        assert.equal((await fetch(base + path)).status, status)
      }
      if (mode === 'production') {
        assert.equal((await fetch(base + '/api/pair-code', { method: 'POST' })).status, 401)
        const ws = new WebSocket(base.replace('http:', 'ws:') + '/api/ha-ws')
        const [, response] = await once(ws, 'unexpected-response')
        assert.equal(response.statusCode, 401)
        response.destroy()
        continue
      }
      const save = () => fetch(base + '/api/storage', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: 'en', revisions: { lang: null } }),
      })
      assert.equal((await save()).status, 200)
      assert.equal((await save()).status, 409)
      const post = () => fetch(base + '/api/archive/project', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({confirm:true}),
      })
      const { name } = await (await post()).json()
      const saved = await fetch(base + '/api/archive/project?name=' + name)
      assert.equal(saved.headers.get('cache-control'), 'no-store')
      assert.equal((await saved.json()).data.fields.lang, 'en')
      assert.equal((await fetch(base + '/api/archive/project?name=../yggdrasil-state.json')).status, 400)
      assert.equal((await fetch(base + '/api/archive/project?name=daily-1700000000000-00000000-0000-0000-0000-000000000000.json')).status, 404)
      assert.equal((await fetch(base + '/api/archive/history?span=10000&from=1&until=999999999')).status, 400)
      assert.equal((await fetch(base + '/api/storage/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })).status, 400)
      assert.equal((await fetch(base + '/api/storage/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })).status, 200)
      assert.deepEqual(await (await fetch(base + '/api/storage')).json(),
        { updatedAt: null, revisions: {}, powerLimit: { limitKw: null } })
      const statusAfterReset = await (await fetch(base + '/api/archive/status')).json()
      assert.ok(statusAfterReset.snapshots.some(s => s.kind === 'reset'))
      assert.ok(statusAfterReset.events.some(e => e.code === 'conflict'))
      await writeFile(file, '{')
      assert.equal((await fetch(base + '/api/storage')).status, 503)
      assert.equal((await save()).status, 503)
      assert.equal(await readFile(file, 'utf8'), '{')
    } finally {
      if (child.exitCode === null) {
        const done = once(child, 'exit')
        child.kill()
        await done
      }
    }
  }
})
