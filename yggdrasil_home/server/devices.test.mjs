import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fork } from 'node:child_process'
import { createHash, randomUUID, X509Certificate } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket, { WebSocketServer } from 'ws'
import { createDevices, deviceName } from './devices.mjs'
import { createCharging, createPlugSwitch, reportedBattery, validPlug } from './charging.mjs'
import { createViewLocks } from './viewLocks.mjs'
import { loadWallpanel, reportedApp } from './wallpanel.mjs'
import { DEFAULT_TABLET_PROFILE, validTabletAccess } from './userAccess.mjs'

const loopback = '127.0.0.1'
const HOUR = 3600_000
const DAY = 24 * HOUR
const sha256 = value => createHash('sha256').update(value).digest('hex')

if (process.argv[2] === 'serve') await serve()
else suite()

function release(bytes) {
  return { versionCode: 9, versionName: '0.3.0', size: bytes.length, sha256: sha256(bytes), url: 'https://github.com/example/app.apk' }
}

// Child process: the real server. A killed and restarted process is a real restart.
async function serve() {
  const { server, tablet } = await import('./index.mjs')
  // Presented as the Supervisor's address, so that the parent can act as Ingress.
  server.on('connection', socket => Object.defineProperty(socket, 'remoteAddress', { value: '172.30.32.2' }))
  server.listen(0, loopback)
  await once(server, 'listening')
  await tablet.refresh()
  process.send({ ingress: server.address().port, tablet: tablet.status().port, state: tablet.status().state })
}

function suite() {
  test('device names', () => {
    assert.equal(deviceName('  Hallway \n tablet '), 'Hallway tablet')
    assert.equal(deviceName('Stue Æ <b>'), 'Stue Æ <b>')
    assert.equal(deviceName('a\u202eb'), 'a b')
    for (const bad of ['', '   ', '\u200b', 'x'.repeat(41), 5, null, {}, ['x']]) assert.equal(deviceName(bad), null)
  })

  test('device store: hashing, reload, rotation, expiry and revocation', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-devices-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'tablet-devices.json')
    const open = async () => {
      const store = createDevices(file)
      assert.equal(await store.load(), true)
      return store
    }
    const start = Date.now()
    t.mock.timers.enable({ apis: ['Date'], now: start })

    let store = await open()
    assert.deepEqual(store.list(), [])
    const hall = await store.add('Hallway')
    const kitchen = await store.add('Kitchen')
    assert.match(hall.key, /^[0-9a-f]{64}$/)
    assert.notEqual(hall.key, kitchen.key)
    const text = await readFile(file, 'utf8')
    assert.ok(!text.includes(hall.key) && text.includes(sha256(hall.key)), 'only the hash is stored')
    assert.deepEqual(Object.keys(store.list()[0]), ['id', 'name', 'createdAt', 'seenAt'], 'lists never contain hashes')
    assert.equal(store.find(sha256(hall.key)), null, 'a stolen hash is not a key')
    for (const bad of [undefined, null, '', 'x', hall.key.toUpperCase(), [hall.key]]) assert.equal(store.find(bad), null)

    store = await open()
    assert.deepEqual(store.find(hall.key), { id: hall.device.id, name: 'Hallway', rotate: false })

    // Contact is stored at most once an hour, and never moves backwards.
    t.mock.timers.setTime(start + HOUR / 2)
    store.touch(hall.device.id)
    assert.equal(store.list()[0].seenAt, start)
    t.mock.timers.setTime(start - 200 * DAY)
    assert.ok(store.find(hall.key))
    assert.equal(store.list()[0].seenAt, start)

    // Rotation: the old key works until the new one is used, and for a day after that.
    t.mock.timers.setTime(start + 8 * DAY)
    assert.equal(store.find(hall.key).rotate, true)
    const lost = await store.rotate(hall.device.id)
    assert.ok(store.find(hall.key), 'a lost response changes nothing')
    const next = await store.rotate(hall.device.id)
    assert.equal(store.find(lost), null)
    store = await open()
    assert.ok(store.find(hall.key))
    assert.equal(store.find(next).rotate, false)
    assert.equal(store.find(hall.key).rotate, true, 'a replaced key asks for a new one')
    await store.remove('unknown')
    t.mock.timers.setTime(start + 9 * DAY - 1)
    assert.ok(store.find(hall.key))
    t.mock.timers.setTime(start + 9 * DAY)
    assert.equal(store.find(hall.key), null)
    assert.ok(store.find(next))

    // 90 days without contact. The kitchen tablet was last seen on the first day.
    t.mock.timers.setTime(start + 90 * DAY)
    assert.ok(store.find(kitchen.key))
    t.mock.timers.setTime(start + 180 * DAY + 1)
    assert.equal(store.find(kitchen.key), null)
    assert.deepEqual(store.list(), [])
    const spare = await store.add('Spare')
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).devices.map(d => d.name), ['Spare'])

    const other = await store.add('Other')
    assert.equal(await store.remove(spare.device.id), true)
    assert.equal(await store.remove(spare.device.id), false)
    assert.equal(store.find(spare.key), null)
    store = await open()
    assert.equal(store.find(spare.key), null, 'still revoked after a restart')
    assert.ok(store.find(other.key))
    await store.clear()
    assert.deepEqual((await open()).list(), [])
    assert.deepEqual(await readdir(dir), ['tablet-devices.json'], 'no temporary files left')
  })

  test('device store fails closed and recovers', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-devices-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    t.mock.method(console, 'error', () => {})
    const file = join(dir, 'tablet-devices.json')
    const first = createDevices(file)
    await first.load()
    const { key, device } = await first.add('Hallway')
    const good = await readFile(file, 'utf8')
    const stored = JSON.parse(good)
    const broken = change => JSON.stringify({ ...stored, devices: [{ ...stored.devices[0], ...change }] })
    for (const bad of ['', '{', 'null', '[]', '{"version":2,"devices":[]}', '{"version":1}', broken({ hash: 'x' }),
      broken({ seenAt: '1' }), broken({ name: '' }), broken({ id: 1 }), broken({ oldHash: sha256('x') })]) {
      await writeFile(file, bad)
      const store = createDevices(file)
      assert.equal(await store.load(), false, bad)
      assert.equal(store.available(), false)
      assert.equal(store.find(key), null)
      await assert.rejects(store.add('New'))
      await assert.rejects(store.remove(device.id))
      assert.equal(await readFile(file, 'utf8'), bad, 'a damaged file is never replaced silently')
      await writeFile(file, good)
      await store.flush()
      assert.ok(store.find(key), 'works again once the file is readable')
    }
    await writeFile(file, '{')
    const damaged = createDevices(file)
    await damaged.load()
    await damaged.clear()
    assert.equal(damaged.available(), true)
    assert.ok(await damaged.add('New'))

    // A folder that disappears stands in for a full or read-only disk.
    const away = dir + '-away'
    t.after(() => rm(away, { recursive: true, force: true }))
    const store = createDevices(file)
    await store.load()
    const kept = await store.add('Kept')
    await rename(dir, away)
    await assert.rejects(store.add('Not saved'))
    assert.ok(!store.list().some(d => d.name === 'Not saved'))
    await assert.rejects(store.remove(kept.device.id), 'an unsaved revocation is reported')
    assert.equal(store.find(kept.key), null, 'but access ends at once')
    await rename(away, dir)
    await store.flush()
    const reopened = createDevices(file)
    await reopened.load()
    assert.equal(reopened.find(kept.key), null, 'and it is stored as soon as that is possible')
  })

  test('wall panel app: reports, checksum and stored version', async t => {
    assert.deepEqual(reportedApp('wallpanel/0.2.0; update=auto'), { version: '0.2.0', update: 'auto' })
    for (const bad of [undefined, '', ['x'], 'wallpanel/0.2.0', 'wallpanel/1; update=auto', 'wallpanel/..; update=auto',
      'wallpanel/0.2.0; update=now', 'wallpanel/0.2.0; update=auto\n', 'other/0.2.0; update=auto', 'wallpanel/<b>; update=auto']) {
      assert.equal(reportedApp(bad), null, String(bad))
    }
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-wallpanel-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const errors = t.mock.method(console, 'error', () => {})
    assert.equal(await loadWallpanel(dir), null)
    assert.equal(errors.mock.callCount(), 0, 'an add-on without the app is not a fault')
    const bytes = Buffer.from('demo app')
    const good = release(bytes)
    await writeFile(join(dir, 'wallpanel.apk'), bytes)
    for (const bad of [{ sha256: sha256('other') }, { size: 9 }, { versionCode: 0 }, { versionName: '1"' }, { url: 'http://github.com/x' }]) {
      await writeFile(join(dir, 'wallpanel.json'), JSON.stringify({ ...good, ...bad }))
      assert.equal(await loadWallpanel(dir), null, JSON.stringify(bad))
    }
    await writeFile(join(dir, 'wallpanel.json'), JSON.stringify(good))
    assert.deepEqual(await loadWallpanel(dir), { release: good, bytes })

    const file = join(dir, 'tablet-devices.json')
    const store = createDevices(file)
    await store.load()
    const { device } = await store.add('Hallway')
    store.report(device.id, { version: '0.2.0', update: 'manual' })
    store.report('unknown', { version: '0.2.0', update: 'manual' })
    await store.add('Kitchen')
    const reopened = createDevices(file)
    assert.equal(await reopened.load(), true)
    assert.deepEqual(reopened.list().map(d => d.app), [{ version: '0.2.0', update: 'manual' }, undefined])
  })

  test('charging: limits, wrong plug, silence and failures', async t => {
    assert.deepEqual(reportedBattery('72; plugged=yes'), { percent: 72, plugged: true })
    for (const bad of [undefined, '', ['x'], '101; plugged=yes', '-1; plugged=no', '7', '7; plugged=maybe', '7; plugged=no\n']) {
      assert.equal(reportedBattery(bad), null)
    }
    for (const bad of ['light.demo', 'switch.', 'switch.A', 'switch.a/../b', 'switch.a\n', null, ['switch.a']]) assert.equal(validPlug(bad), false)

    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const plugs = new Map([['hall', 'switch.hall']])
    const devices = {
      plug: id => plugs.get(id), list: () => [{ id: 'hall' }, { id: 'other' }],
      setPlug: async (id, plug) => { if (plug) plugs.set(id, plug); else plugs.delete(id) },
    }
    let sent = []
    let broken = false
    const charging = createCharging({ devices, logger: { error() {} }, switchPlug: async (plug, on) => {
      if (broken) throw new Error('down')
      sent.push(plug + (on ? ' on' : ' off'))
    } })
    const says = async (percent, plugged, id = 'hall') => {
      sent = []
      await charging.report(id, { percent, plugged })
      return sent
    }
    // It charges all the way up, and then rests all the way down.
    assert.deepEqual(await says(41, true), [])
    assert.deepEqual(await says(79, true), [])
    assert.deepEqual(await says(80, true), ['switch.hall off'])
    assert.deepEqual(await says(80, false), [])
    assert.deepEqual(await says(41, false), [])
    assert.deepEqual(await says(40, false), ['switch.hall on'])
    assert.deepEqual(await says(5, false, 'other'), [], 'no plug chosen')
    assert.deepEqual(await says(60, true), [])

    // Switching it off changes nothing for the tablet: the plug feeds something else and gets its power back.
    for (let i = 0; i < 3; i++) assert.deepEqual(await says(90, true), ['switch.hall off'])
    assert.equal(charging.info('hall').charging.problem, undefined)
    assert.deepEqual(await says(90, true), ['switch.hall on'])
    assert.deepEqual(await says(90, true), [], 'and is then left alone')
    assert.equal(charging.info('hall').charging.problem, 'no-effect')
    // Another plug starts afresh, and the old one stays on.
    sent = []
    await charging.choose('hall', 'switch.right')
    assert.deepEqual(sent, ['switch.hall on', 'switch.right off'])
    assert.equal(charging.info('hall').charging.problem, undefined)

    // Failures are shown and tried again, and do not count as a wrong plug.
    broken = true
    for (let i = 0; i < 5; i++) await says(30, false)
    assert.equal(charging.info('hall').charging.problem, 'unreachable')
    broken = false
    assert.deepEqual(await says(30, false), ['switch.right on'])
    assert.deepEqual(charging.info('hall'), { battery: { percent: 30, plugged: false }, charging: { plug: 'switch.right' } })

    // A silent tablet gets power once, also when the first attempt fails.
    await says(60, false)
    const later = async ms => {
      t.mock.timers.setTime(Date.now() + ms)
      sent = []
      await charging.check()
      return sent
    }
    assert.deepEqual(await later(19 * 60_000), [])
    broken = true
    assert.deepEqual(await later(60_000), [])
    broken = false
    assert.deepEqual(await later(60_000), ['switch.right on'])
    assert.deepEqual(await later(60_000), [])

    sent = []
    await charging.choose('hall', null)
    assert.deepEqual(sent, ['switch.right on'], 'a plug that is no longer used stays on')
    assert.deepEqual(await says(95, true), [])

    // The command itself.
    let request
    const upstream = { restBaseUrl: 'http://ha.test/api', token: 'demo' }
    const answer = ok => async (url, options) => { request = { url, ...options }; return { ok, status: ok ? 200 : 500 } }
    await createPlugSwitch(() => upstream, answer(true))('switch.hall', false)
    assert.deepEqual([request.url, request.method, request.body, request.redirect],
      ['http://ha.test/api/services/switch/turn_off', 'POST', '{"entity_id":"switch.hall"}', 'error'])
    await assert.rejects(createPlugSwitch(() => upstream, answer(false))('switch.hall', true))
    await assert.rejects(createPlugSwitch(() => null, answer(true))('switch.hall', true))
  })

  test('view locks: hashing, attempts, time and damaged files', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-locks-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    t.mock.method(console, 'error', () => {})
    const start = Date.now()
    t.mock.timers.enable({ apis: ['Date'], now: start })
    const file = join(dir, 'view-locks.json')
    let locks = createViewLocks(file)
    await locks.load()
    assert.equal(locks.closed('a', 'view'), false)
    const before = locks.revision()
    await locks.set('view', '4821')
    assert.notEqual(locks.revision(), before)
    assert.ok(!(await readFile(file, 'utf8')).includes('4821'), 'only a hash is stored')

    locks = createViewLocks(file)
    await locks.load()
    assert.deepEqual([locks.list(), locks.closed('a', 'view')], [['view'], true])
    assert.deepEqual(await locks.unlock('a', 'view', '4821'), { ok: true })
    assert.deepEqual([locks.closed('a', 'view'), locks.closed('b', 'view')], [false, true], 'only for that client')
    t.mock.timers.setTime(start + 9 * 60_000)
    assert.equal(locks.extend('a', 'view'), true)
    t.mock.timers.setTime(start + 18 * 60_000)
    assert.equal(locks.closed('a', 'view'), false)
    t.mock.timers.setTime(start + 19 * 60_000)
    assert.deepEqual([locks.closed('a', 'view'), locks.extend('a', 'view')], [true, false])

    // Parallel guesses share the same five attempts, and the right PIN waits as well.
    const guesses = await Promise.all(Array.from({ length: 8 }, () => locks.unlock('a', 'view', '0000')))
    assert.deepEqual(guesses.map(g => g.left ?? 'wait').sort(), [1, 2, 3, 4, 'wait', 'wait', 'wait', 'wait'])
    assert.deepEqual(await locks.unlock('a', 'view', '4821'), { wait: 60 })
    assert.deepEqual(await locks.unlock('b', 'view', '4821'), { ok: true })
    t.mock.timers.setTime(start + 20 * 60_000)
    assert.deepEqual(await locks.unlock('a', 'view', '0000'), { wait: 120 })
    t.mock.timers.setTime(start + 22 * 60_000)
    assert.deepEqual(await locks.unlock('a', 'view', '4821'), { ok: true })
    assert.deepEqual(await locks.unlock('a', 'view', '0000'), { left: 4 }, 'the right PIN starts over')

    await locks.set('view', '1111')
    assert.equal(locks.closed('a', 'view'), true, 'a new PIN closes the view')
    await locks.unlock('a', 'view', '1111')
    locks.close('a')
    assert.equal(locks.closed('a', 'view'), true)
    await locks.set('view', null)
    assert.deepEqual([locks.closed('a', 'view'), locks.list()], [false, []])

    for (const bad of ['{', 'null', '{"version":2,"views":{}}', '{"version":1,"views":{"x":{"salt":"1","hash":"2"}}}']) {
      await writeFile(file, bad)
      const damaged = createViewLocks(file)
      assert.equal(await damaged.load(), false, bad)
      await assert.rejects(damaged.set('view', '1234'))
      assert.equal(await readFile(file, 'utf8'), bad)
    }
    assert.deepEqual(await readdir(dir), ['view-locks.json'])
  })

  test('tablet access choices are checked', () => {
    const good = { shared: DEFAULT_TABLET_PROFILE, devices: { x: { ...DEFAULT_TABLET_PROFILE, nightFrom: '22:00', nightTo: '06:30' } } }
    assert.equal(validTabletAccess(good), true)
    for (const bad of [{ hiddenModules: ['mimir'] }, { controls: ['lock'] }, { idleMinutes: 121 }, { idleMinutes: 1.5 },
      { clock: 1 }, { nightFrom: '22:00' }, { nightFrom: '24:00', nightTo: '06:00' }, { startView: null }, { extra: 1 }]) {
      assert.equal(validTabletAccess({ ...good, shared: { ...DEFAULT_TABLET_PROFILE, ...bad } }), false, JSON.stringify(bad))
    }
    assert.equal(validTabletAccess({ shared: DEFAULT_TABLET_PROFILE }), false)
  })

  test('a paired tablet survives a server restart and a revoked one does not', { timeout: 60000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-restart-'))
    const file = join(dir, 'tablet-devices.json')
    // Home Assistant: WebSocket commands, and the REST service calls that switch a plug.
    const switched = []
    const rest = http.createServer((req, res) => {
      let text = ''
      req.on('data', chunk => { text += chunk })
      req.on('end', () => {
        switched.push(req.url.split('/').at(-1) + ' ' + JSON.parse(text).entity_id)
        res.end('[]')
      })
    })
    rest.listen(0, loopback)
    await once(rest, 'listening')
    t.after(() => rest.close())
    const mock = new WebSocketServer({ server: rest })
    mock.on('connection', ws => {
      ws.send(JSON.stringify({ type: 'auth_required' }))
      ws.once('message', () => {
        ws.send(JSON.stringify({ type: 'auth_ok' }))
        ws.on('message', data => {
          const { id, type } = JSON.parse(data)
          const result = type === 'config/auth/list' ? [
            { id: 'demo-admin', is_active: true, group_ids: ['system-admin'] },
            { id: 'demo-user', is_active: true, group_ids: ['system-users'] },
          ] : null
          ws.send(JSON.stringify({ id, type: 'result', success: true, result }))
        })
      })
    })
    await writeFile(join(dir, 'options.json'), JSON.stringify({ tablet_host: loopback }))
    const apk = Buffer.from('demo app')
    await writeFile(join(dir, 'wallpanel.apk'), apk)
    await writeFile(join(dir, 'wallpanel.json'), JSON.stringify(release(apk)))

    let child
    let ports
    let log = ''
    const stop = async () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return
      const gone = once(child, 'exit')
      child.kill('SIGKILL')
      await gone
    }
    const start = async () => {
      child = fork(fileURLToPath(import.meta.url), ['serve'], {
        silent: true, execArgv: [],
        env: { ...process.env, NODE_TEST_CONTEXT: '', NODE_ENV: 'production', SUPERVISOR_TOKEN: '', DATA_DIR: dir, SSL_DIR: dir, WALLPANEL_DIR: dir,
          TABLET_PORT: '0', HA_URL: 'http://' + loopback + ':' + mock.address().port, HA_TOKEN: randomUUID() },
      })
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log += chunk })
      ;[ports] = await Promise.race([once(child, 'message'), once(child, 'exit').then(() => { throw new Error(log) })])
      assert.equal(ports.state, 'ready', log)
    }
    t.after(async () => {
      await stop()
      for (const ws of mock.clients) ws.terminate()
      mock.close()
      await rm(dir, { recursive: true, force: true })
    })
    await start()

    const send = (lib, options, body) => new Promise((resolve, reject) => {
      const req = lib.request({ host: loopback, agent: false, ...options }, res => {
        let text = ''
        res.on('data', chunk => { text += chunk })
        res.on('end', () => {
          let data = text
          try { data = JSON.parse(text) } catch { /* binary or empty */ }
          resolve({ status: res.statusCode, data, text })
        })
      })
      req.on('error', reject)
      req.end(body === undefined ? undefined : JSON.stringify(body))
    })
    const ingress = (path, body, user = 'demo-admin') => send(http, { port: ports.ingress, path,
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-remote-user-id': user, 'content-type': 'application/json' } }, body)
    // The tablet trusts the household CA, exactly as the wall panel app does.
    const der = await fetch('http://' + loopback + ':' + ports.ingress + '/api/tablet-ca',
      { headers: { 'x-remote-user-id': 'demo-admin' } }).then(res => res.arrayBuffer())
    const ca = new X509Certificate(Buffer.from(der)).toString()
    const ask = (path, session, body, headers) => send(https, { port: ports.tablet, path, ca,
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(session && { 'x-yggdrasil-session': session }), ...headers } }, body)
    const newCode = async () => (await ingress('/api/pair-code', {})).data.code
    const connect = session => new WebSocket('wss://' + loopback + ':' + ports.tablet + '/api/ha-ws', session, { ca })
    const refusal = async session => {
      const [, res] = await once(connect(session), 'unexpected-response')
      res.destroy()
      return res.statusCode
    }

    // Pairing with a name gives a durable key.
    const code = await newCode()
    assert.match(code, /^[0-9]{10}$/)
    for (const name of ['', 'x'.repeat(41), 7, null]) {
      assert.equal((await ask('/api/pair', null, { code, name })).status, 400, 'a bad name does not use up the code')
    }
    const paired = await ask('/api/pair', null, { code, name: 'Hallway' })
    assert.equal(paired.status, 200)
    assert.deepEqual(Object.keys(paired.data), ['session', 'device'])
    assert.match(paired.data.session, /^[0-9a-f]{64}$/)
    assert.equal(paired.data.device.name, 'Hallway')
    assert.equal((await ask('/api/pair', null, { code, name: 'Again' })).status, 401, 'single use')
    const hall = paired.data
    const kitchen = (await ask('/api/pair', null, { code: await newCode(), name: 'Kitchen' })).data
    // Pairing with only the code still works as before.
    const plain = (await ask('/api/pair', null, { code: await newCode() })).data
    assert.deepEqual(Object.keys(plain), ['session'])
    assert.equal((await ask('/api/info', plain.session)).data.device, undefined)

    const info = (await ask('/api/info', hall.session)).data
    assert.deepEqual(info.device, { ...hall.device, rotate: false })
    assert.deepEqual([info.canPair, info.canEdit, info.canReset, info.canDeploy], [false, false, false, false])
    assert.equal((await ask('/api/storage', hall.session)).status, 200)
    assert.equal((await ask('/api/info', hall.session, undefined, { origin: 'https://evil.example' })).status, 401)
    assert.equal((await ingress('/api/info')).data.device, undefined)

    // The wall panel app: offered to the app and to administrators, never without signing in.
    const offer = async (session, app) => (await ask('/api/info', session, undefined, app && { 'x-yggdrasil-app': app })).data.wallpanel
    assert.equal(info.wallpanel, undefined, 'a browser on a tablet has no use for it')
    assert.deepEqual(await offer(hall.session, 'wallpanel/0.2.0; update=manual'), { ...release(apk), requested: false })
    assert.equal((await ingress('/api/info')).data.wallpanel.versionName, '0.3.0')
    assert.equal((await ingress('/api/info', undefined, 'demo-user')).data.wallpanel, undefined)
    assert.equal((await ask('/api/wallpanel/apk')).status, 401)
    assert.equal((await ask('/api/wallpanel/apk', hall.session, {})).status, 405)
    assert.deepEqual([(await ask('/api/wallpanel/apk', hall.session)).text, (await ingress('/api/wallpanel/apk')).text], ['demo app', 'demo app'])
    const update = { id: hall.device.id, confirm: true }
    const askUpdate = (body, user) => ingress('/api/tablet-devices/update', body, user).then(r => r.status)
    assert.equal(await askUpdate(update), 409, 'someone must be at the tablet')
    await offer(hall.session, 'wallpanel/0.2.0; update=auto')
    await offer(kitchen.session, 'wallpanel/0.2.0; update=auto')
    assert.equal(await askUpdate(update, 'demo-user'), 403)
    assert.equal((await ask('/api/tablet-devices/update', kitchen.session, update)).status, 403)
    assert.equal(await askUpdate({ id: hall.device.id }), 400)
    assert.equal(await askUpdate({ id: 'unknown', confirm: true }), 404)
    assert.equal(await askUpdate(update), 200)
    const apps = async () => (await ingress('/api/tablet-devices')).data.devices.map(d => [d.app?.version, d.updating])
    assert.deepEqual(await apps(), [['0.2.0', true], ['0.2.0', false]])
    assert.equal((await offer(kitchen.session, 'wallpanel/0.2.0; update=auto')).requested, false)
    assert.equal((await offer(hall.session, 'wallpanel/0.2.0; update=auto')).requested, true)
    assert.equal((await offer(hall.session, 'wallpanel/0.3.0; update=auto')).requested, false, 'done')
    assert.deepEqual(await apps(), [['0.3.0', false], ['0.2.0', false]])

    // Charging: only an administrator chooses the plug, and one plug serves one tablet.
    const plug = { id: hall.device.id, plug: 'switch.demo_hall', confirm: true }
    const choose = (body, user) => ingress('/api/tablet-devices/charging', body, user).then(r => r.status)
    assert.equal(await choose(plug, 'demo-user'), 403)
    assert.equal((await ask('/api/tablet-devices/charging', hall.session, plug)).status, 403)
    for (const bad of [{ ...plug, confirm: false }, { ...plug, plug: 'light.demo' }, { ...plug, plug: undefined }, { ...plug, id: 1 }]) {
      assert.equal(await choose(bad), 400)
    }
    assert.equal(await choose({ ...plug, id: 'unknown' }), 404)
    assert.equal(await choose(plug), 200)
    assert.equal(await choose({ ...plug, id: kitchen.device.id }), 409)
    const battery = (session, value) => ask('/api/info', session, undefined, { 'x-yggdrasil-app': 'wallpanel/0.3.0; update=auto', 'x-yggdrasil-battery': value })
    const until = async count => { for (let i = 0; i < 100 && switched.length < count; i++) await new Promise(resolve => setTimeout(resolve, 20)) }
    await battery(kitchen.session, '90; plugged=yes')
    await battery(hall.session, '85; plugged=yes')
    await until(1)
    await battery(hall.session, '40; plugged=no')
    await until(2)
    assert.deepEqual(switched, ['turn_off switch.demo_hall', 'turn_on switch.demo_hall'])
    assert.deepEqual((await ingress('/api/tablet-devices')).data.devices.map(d => [d.battery.percent, d.charging?.plug]),
      [[40, 'switch.demo_hall'], [90, undefined]])

    // Neither the disk nor the log contains a key or a code.
    const stored = await readFile(file, 'utf8')
    for (const secret of [hall.session, kitchen.session, plain.session]) {
      assert.ok(!stored.includes(secret) && !log.includes(secret))
    }
    assert.ok(!log.includes(code))

    // Only administrators on Ingress can list and revoke.
    const listed = await ingress('/api/tablet-devices')
    assert.deepEqual(listed.data.devices.map(d => [d.name, d.connected]), [['Hallway', false], ['Kitchen', false]])
    assert.ok(!/hash/i.test(listed.text) && !listed.text.includes(sha256(hall.session)))
    const revoke = { id: hall.device.id, confirm: true }
    assert.equal((await ingress('/api/tablet-devices', undefined, 'demo-user')).status, 403)
    assert.equal((await ingress('/api/tablet-devices/revoke', revoke, 'demo-user')).status, 403)
    assert.equal((await ask('/api/tablet-devices', kitchen.session)).status, 403)
    assert.equal((await ask('/api/tablet-devices/revoke', kitchen.session, revoke)).status, 403)
    assert.equal((await ask('/api/tablet-devices')).status, 401)
    assert.equal((await ingress('/api/tablet-devices/revoke', { id: hall.device.id })).status, 400)
    assert.equal((await ingress('/api/tablet-devices/revoke', { id: 'unknown', confirm: true })).status, 404)

    // Hard restart: named devices stay paired, the 24-hour session does not.
    await stop()
    await start()
    assert.equal((await ask('/api/info', hall.session)).status, 200)
    assert.equal((await ask('/api/info', kitchen.session)).status, 200)
    assert.equal((await ask('/api/info', plain.session)).status, 401)
    assert.equal((await ingress('/api/tablet-devices')).data.devices[0].charging.plug, 'switch.demo_hall')

    // Tablets see everyday parts only, unless an administrator chooses otherwise.
    const put = (body, revisions = {}) => send(http, { port: ports.ingress, path: '/api/storage', method: 'PUT',
      headers: { 'x-remote-user-id': 'demo-admin', 'content-type': 'application/json' } }, { ...body, revisions })
    const lamp = (id, name) => ({ id, name, cards: [{ id: id + '-card', type: 'entity', entityId: 'light.demo_' + id }] })
    const layout = { setupDone: true, views: [lamp('open', 'Open'), lamp('safe', 'Safe')] }
    assert.equal((await put({ layout }, { layout: null })).status, 200)
    const first = (await ask('/api/info', hall.session)).data
    assert.deepEqual(first.limits.hiddenModules, ['load', 'vanaheim', 'heimdall', 'activity'])
    assert.deepEqual(first.panel, { startView: '', idleMinutes: 5, clock: false, nightFrom: '', nightTo: '' })
    assert.equal((await ask('/api/vanaheim/graphs', hall.session)).status, 403)
    const special = { ...DEFAULT_TABLET_PROFILE, hiddenModules: [], hiddenViews: ['open'], clock: true, startView: 'safe' }
    const tabletAccess = { shared: DEFAULT_TABLET_PROFILE, devices: { [hall.device.id]: special } }
    assert.equal((await put({ tabletAccess }, { tabletAccess: null })).status, 200)
    const changed = (await ask('/api/info', hall.session)).data
    assert.deepEqual([changed.panel.clock, changed.limits.hiddenModules], [true, []])
    assert.notEqual(changed.project, first.project, 'the tablet knows that it should load again')
    assert.equal((await ask('/api/info', kitchen.session)).data.panel.clock, false)
    assert.equal((await ask('/api/vanaheim/graphs', hall.session)).status, 200)
    assert.equal((await ask('/api/vanaheim/graphs', kitchen.session)).status, 403)
    const project = async session => (await ask('/api/storage', session)).data
    assert.deepEqual((await project(hall.session)).layout.views.map(v => v.id), ['safe'])
    assert.equal((await project(kitchen.session)).tabletAccess, undefined)

    // A locked view shows its name only, and its devices cannot be controlled.
    const lock = { id: 'safe', pin: '4821' }
    for (const pin of ['482', '48210', 4821, 'abcd', undefined]) {
      assert.equal((await ingress('/api/view-locks', { id: 'safe', pin })).status, 400)
    }
    assert.equal((await ingress('/api/view-locks', lock, 'demo-user')).status, 403)
    assert.equal((await ask('/api/view-locks', kitchen.session, lock)).status, 403)
    assert.equal((await ask('/api/view-locks', kitchen.session)).status, 403)
    assert.equal((await ask('/api/view-locks/open', null, lock)).status, 401)
    const panelWs = connect(kitchen.session)
    await once(panelWs, 'message')
    const turnOn = async (id, name) => {
      panelWs.send(JSON.stringify({ id, type: 'call_service', domain: 'light', service: 'turn_on', target: { entity_id: 'light.demo_' + name } }))
      return JSON.parse((await once(panelWs, 'message'))[0]).success
    }
    assert.equal(await turnOn(1, 'safe'), true)
    assert.equal((await ingress('/api/view-locks', lock)).status, 200)
    assert.deepEqual((await ingress('/api/view-locks')).data, { views: ['safe'] })
    const hidden = await ask('/api/storage', kitchen.session)
    assert.deepEqual(hidden.data.layout.views[1], { id: 'safe', name: 'Safe', cards: [], locked: true })
    assert.ok(!hidden.text.includes('demo_safe'))
    assert.deepEqual((await ingress('/api/storage')).data.layout, layout, 'administrators see everything')
    assert.deepEqual([await turnOn(2, 'safe'), await turnOn(3, 'open')], [false, true])
    assert.deepEqual(await ask('/api/view-locks/open', kitchen.session, { id: 'safe', pin: '0000' }).then(r => [r.status, r.data]), [403, { left: 4 }])
    assert.equal((await ask('/api/view-locks/open', hall.session, { id: 'open', pin: '0000' })).status, 404, 'a hidden view')
    assert.equal((await ask('/api/view-locks/keep', kitchen.session, { id: 'safe' })).status, 403)
    assert.deepEqual((await ask('/api/view-locks/open', kitchen.session, lock)).data, { cards: layout.views[1].cards })
    assert.equal(await turnOn(4, 'safe'), true)
    assert.equal((await ask('/api/view-locks/keep', kitchen.session, { id: 'safe' })).status, 200)
    assert.equal((await ask('/api/view-locks/close', kitchen.session, {})).status, 200)
    assert.equal(await turnOn(5, 'safe'), false)
    assert.equal((await ask('/api/view-locks/open', kitchen.session, lock)).status, 200)
    assert.equal((await project(kitchen.session)).layout.views[1].locked, true, 'loading the page again locks it')
    assert.equal(await turnOn(6, 'safe'), false)
    assert.equal(log.includes('4821'), false)
    panelWs.terminate()
    await stop()
    const locksFile = join(dir, 'view-locks.json')
    const goodLocks = await readFile(locksFile)
    await writeFile(locksFile, 'damaged')
    await start()
    assert.equal((await ask('/api/storage', kitchen.session)).status, 503, 'never shown when the locks are unknown')
    assert.equal((await ingress('/api/storage')).status, 200)
    await stop()
    await writeFile(locksFile, goodLocks)
    await start()
    assert.equal((await project(kitchen.session)).layout.views[1].locked, true)

    // Rotation, including a restart between receiving and using the new key.
    assert.equal((await ask('/api/tablet-key/rotate', plain.session, {})).status, 401)
    assert.equal((await ingress('/api/tablet-key/rotate', {})).status, 403)
    const session = (await ask('/api/tablet-key/rotate', (await ask('/api/pair', null, { code: await newCode() })).data.session, {}))
    assert.equal(session.status, 403, 'unnamed sessions have no key to replace')
    const rotated = (await ask('/api/tablet-key/rotate', kitchen.session, {})).data.session
    assert.match(rotated, /^[0-9a-f]{64}$/)
    await stop()
    await start()
    assert.equal((await ask('/api/info', kitchen.session)).status, 200)
    assert.equal((await ask('/api/info', rotated)).data.device.id, kitchen.device.id)

    // Revoking one device closes its live connection and leaves the other alone.
    const hallWs = connect(hall.session)
    const kitchenWs = connect(rotated)
    await Promise.all([once(hallWs, 'message'), once(kitchenWs, 'message')])
    assert.deepEqual((await ingress('/api/tablet-devices')).data.devices.map(d => d.connected), [true, true])
    const closed = once(hallWs, 'close')
    assert.equal((await ingress('/api/tablet-devices/revoke', revoke)).status, 200)
    await closed
    assert.equal((await ask('/api/info', hall.session)).status, 401)
    assert.equal(await refusal(hall.session), 401)
    assert.equal(kitchenWs.readyState, WebSocket.OPEN)
    kitchenWs.send(JSON.stringify({ id: 1, type: 'ping' }))
    assert.equal(JSON.parse((await once(kitchenWs, 'message'))[0]).id, 1)
    await stop()
    await start()
    assert.equal((await ask('/api/info', hall.session)).status, 401, 'still refused after a restart')
    assert.equal((await ask('/api/info', rotated)).status, 200)

    // A damaged file says "try later" (503), so that tablets keep their keys.
    await stop()
    const good = await readFile(file)
    await writeFile(file, 'damaged')
    await start()
    assert.equal((await ask('/api/info', rotated)).status, 503)
    assert.equal(await refusal(rotated), 503)
    assert.equal((await ask('/api/info')).status, 401)
    assert.equal((await ingress('/api/tablet-devices')).status, 503)
    const spare = await newCode()
    assert.equal((await ask('/api/pair', null, { code: spare, name: 'Spare' })).status, 503)
    assert.equal((await ask('/api/pair', null, { code: spare })).status, 200, 'the code was not used up')
    await stop()
    await writeFile(file, good)
    await start()
    assert.equal((await ask('/api/info', rotated)).status, 200)

    // Disconnecting all also covers named devices, permanently.
    assert.equal((await ingress('/api/tablet-sessions/revoke', { confirm: true })).status, 200)
    assert.equal((await ask('/api/info', rotated)).status, 401)
    await stop()
    await start()
    assert.equal((await ask('/api/info', rotated)).status, 401)
    assert.deepEqual((await ingress('/api/tablet-devices')).data.devices, [])
    // So does a dashboard reset.
    const last = (await ask('/api/pair', null, { code: await newCode(), name: 'Last' })).data.session
    assert.equal((await ingress('/api/storage/reset', { confirm: true })).status, 200)
    assert.equal((await ask('/api/info', last)).status, 401)
  })
}
