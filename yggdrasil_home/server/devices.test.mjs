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

const loopback = '127.0.0.1'
const HOUR = 3600_000
const DAY = 24 * HOUR
const sha256 = value => createHash('sha256').update(value).digest('hex')

if (process.argv[2] === 'serve') await serve()
else suite()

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

  test('a paired tablet survives a server restart and a revoked one does not', { timeout: 60000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-restart-'))
    const file = join(dir, 'tablet-devices.json')
    const mock = new WebSocketServer({ host: loopback, port: 0 })
    await once(mock, 'listening')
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
        env: { ...process.env, NODE_TEST_CONTEXT: '', NODE_ENV: 'production', SUPERVISOR_TOKEN: '', DATA_DIR: dir, SSL_DIR: dir,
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
