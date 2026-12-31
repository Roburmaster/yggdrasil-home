import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { randomUUID, X509Certificate } from 'node:crypto'
import https from 'node:https'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket, { WebSocketServer } from 'ws'
import { tabletCredentials } from './certificates.mjs'
import { pickLanAddress } from './lanAddress.mjs'

const loopback = '127.0.0.1'

test('LAN address selection and certificate memory', async t => {
  const adapter = (name, address, extra) => ({ name, enabled: true, default: false, ipv4: [{ address }], ...extra })
  assert.equal(pickLanAddress(undefined), null)
  assert.equal(pickLanAddress([adapter('eth0', '203.0.113.5'), adapter('hassio', '172.30.32.1'), adapter('eth1', '169.254.1.1')]), null)
  assert.equal(pickLanAddress([adapter('eth0', '10.0.0.5', { enabled: false }), adapter('eth1', '10.0.0.6')]), '10.0.0.6')
  assert.equal(pickLanAddress([adapter('eth0', '10.0.0.5'), adapter('eth1', '10.0.0.6', { default: true })]), '10.0.0.6')
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-lan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const issue = async (address, options = {}) => new X509Certificate(
    (await tabletCredentials(dir, dir, options, async () => address)).cert)
  const first = await issue('10.0.0.5')
  assert.equal((await issue(null)).serialNumber, first.serialNumber, 'an unknown address keeps the certificate')
  const moved = await issue('10.0.0.6')
  assert.ok(moved.checkIP('10.0.0.6') && !moved.checkIP('10.0.0.5') && moved.checkHost('homeassistant.local'))
  const fixed = await issue('10.0.0.6', { tablet_host: 'tablet.example' })
  assert.ok(fixed.checkHost('tablet.example') && !fixed.checkIP('10.0.0.6'))
})

function generate(dir, days) {
  execFileSync(process.env.OPENSSL ?? 'openssl', [
    'req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', String(days),
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-keyout', 'privkey.pem', '-out', 'fullchain.pem',
  ], { cwd: dir, windowsHide: true, stdio: 'pipe' })
}

// Simulate a request received from the Supervisor without exposing a real Ingress port.
function ingress(server, url, method = 'GET', body, user = 'demo-admin') {
  return new Promise(resolve => {
    const req = {
      method,
      url,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(user && { 'x-remote-user-id': user }),
      },
      socket: { remoteAddress: '172.30.32.2' },
      on(event, fn) {
        if (event === 'data' && body !== undefined) fn(Buffer.from(JSON.stringify(body)))
        if (event === 'end') fn()
        return this
      },
    }
    server.emit('request', req, {
      writeHead(status) { this.status = status; return this },
      end(data) { resolve({ status: this.status, data: Buffer.isBuffer(data) ? data : data && JSON.parse(data) }) },
    })
  })
}

test('TLS tablet, pairing, WSS bridge, certificate renewal and failure isolation', { timeout: 30000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-tls-'))
  let closeHistory
  t.after(async () => {
    closeHistory?.()
    await rm(dir, { recursive: true, force: true })
  })
  const mock = new WebSocketServer({ host: loopback, port: 0 })
  await once(mock, 'listening')
  t.after(() => {
    for (const ws of mock.clients) ws.terminate()
    mock.close()
  })
  const secret = randomUUID()
  let adapters // Home Assistant cannot report its network yet
  const users = [
    { id: 'demo-admin', is_owner: false, is_active: true, group_ids: ['system-admin'] },
    { id: 'demo-user', is_owner: false, is_active: true, group_ids: ['system-users'] },
    { id: 'demo-inactive', is_owner: false, is_active: false, group_ids: ['system-admin'] },
  ]
  mock.on('connection', ws => {
    ws.send(JSON.stringify({ type: 'auth_required' }))
    ws.once('message', text => {
      assert.equal(JSON.parse(text).access_token, secret)
      ws.send(JSON.stringify({ type: 'auth_ok' }))
      ws.on('message', data => {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'network') {
          ws.send(JSON.stringify({ id: msg.id, type: 'result', success: Boolean(adapters), result: { adapters } }))
        } else if (msg.type === 'config/auth/list') {
          ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: users }))
        } else ws.send(data.toString())
      })
    })
  })
  Object.assign(process.env, {
    NODE_ENV: 'production', SUPERVISOR_TOKEN: '', DATA_DIR: dir, SSL_DIR: dir,
    HA_URL: 'http://' + loopback + ':' + mock.address().port, HA_TOKEN: secret,
    TABLET_PORT: process.env.YGG_TEST_PORT ?? '8099',
  })
  const app = await import('./index.mjs')
  closeHistory = app.closeHistory
  const { server, tablet } = app
  t.after(() => tablet.close())
  const configure = async options => {
    await writeFile(join(dir, 'options.json'), JSON.stringify(options))
    await tablet.refresh()
    return tablet.status().state
  }
  assert.equal(await configure({ auto_certificate: false }), 'missing')
  assert.equal((await ingress(server, '/api/info')).status, 200)
  assert.equal((await ingress(server, '/api/pair-code', 'POST')).status, 404)
  // Automatic credentials are installed only on a fresh, unconfigured system.
  assert.equal(await configure({}), 'ready')
  assert.equal(tablet.status().hostname, 'homeassistant.local')
  const root = new X509Certificate((await ingress(server, '/api/tablet-ca')).data)
  assert.ok(root.ca)
  assert.equal(root.fingerprint256, tablet.status().local.fingerprint)
  assert.ok(root.raw.equals(tablet.publicRoot()))
  const file = join(dir, 'tablet-tls', 'leaf.pem')
  const first = new X509Certificate(await readFile(file))
  assert.ok(first.verify(root.publicKey))
  assert.ok(first.checkHost('homeassistant.local'))
  tablet.close()
  assert.equal(await configure({}), 'ready')
  assert.equal(new X509Certificate(await readFile(file)).serialNumber, first.serialNumber)
  assert.equal(tablet.status().local.fingerprint, root.fingerprint256)
  // Once the LAN address is known it joins the certificate, and the name keeps working.
  adapters = [
    { name: 'docker0', enabled: true, default: false, ipv4: [{ address: '172.17.0.1' }] },
    { name: 'eth0', enabled: true, default: true, ipv4: [{ address: '10.0.0.5' }] },
  ]
  await tablet.refresh()
  assert.equal(tablet.status().hostname, '10.0.0.5')
  assert.equal(tablet.status().local.alternative, 'homeassistant.local')
  assert.equal(tablet.status().local.fingerprint, root.fingerprint256)
  const both = new X509Certificate(await readFile(file))
  assert.ok(both.checkIP('10.0.0.5') && both.checkHost('homeassistant.local') && both.verify(root.publicKey))
  await tablet.refresh()
  assert.equal(new X509Certificate(await readFile(file)).serialNumber, both.serialNumber)
  const hostOptions = { tablet_host: loopback }
  assert.equal(await configure(hostOptions), 'ready')
  const changed = new X509Certificate(await readFile(file))
  assert.ok(changed.checkIP(loopback))
  assert.notEqual(changed.serialNumber, first.serialNumber)
  const checkTls = () => new Promise((resolve, reject) => {
    https.get('https://' + loopback + ':' + tablet.status().port + '/', { ca: root.toString(), agent: false }, res => {
      assert.ok(res.socket.authorized)
      res.resume()
      resolve(res.socket.getPeerCertificate().serialNumber)
    }).on('error', reject)
  })
  assert.equal(await checkTls(), changed.serialNumber)
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(changed.validTo) - 29 * 86400000 })
  const openssl = process.env.OPENSSL
  try {
    process.env.OPENSSL = join(dir, 'unavailable-openssl')
    await tablet.refresh()
    assert.equal(tablet.status().local.retry, true)
    assert.equal(await checkTls(), changed.serialNumber)
  } finally {
    if (openssl) process.env.OPENSSL = openssl
    else delete process.env.OPENSSL
  }
  await tablet.refresh()
  assert.equal(tablet.status().local.retry, false)
  t.mock.timers.reset()
  const renewed = new X509Certificate(await readFile(file))
  assert.notEqual(renewed.serialNumber, changed.serialNumber)
  assert.ok(renewed.verify(root.publicKey))
  assert.equal(await checkTls(), renewed.serialNumber)
  assert.equal(tablet.status().local.fingerprint, root.fingerprint256)
  const localCode = (await ingress(server, '/api/pair-code', 'POST')).data.code
  const authority = () => loopback + ':' + tablet.status().port
  const origin = () => 'https://' + authority()
  let ca = root.toString()
  function ask(path, body, session, method) {
    return new Promise((resolve, reject) => {
      const text = body ? JSON.stringify(body) : ''
      const req = https.request(origin() + path, {
        ca, agent: false, method: method ?? (body ? 'POST' : 'GET'),
        // Node does not add a length to DELETE by itself.
        headers: { origin: origin(), 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), ...(session && { 'x-yggdrasil-session': session }) },
      }, res => {
        assert.ok(res.socket.authorized)
        assert.ok(['TLSv1.2', 'TLSv1.3'].includes(res.socket.getProtocol()))
        let text = ''
        res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({ status: res.statusCode, data: path === '/' || !text ? text : JSON.parse(text) }))
      })
      req.on('error', reject)
      req.end(text)
    })
  }

  const localSession = (await ask('/api/pair', { code: localCode })).data.session
  assert.ok(localSession)
  assert.equal((await ingress(server, '/api/archive/status')).status, 200)
  for (const endpoint of ['status','history','project']) {
    assert.equal((await ask('/api/archive/' + endpoint, null, localSession)).status, 403)
  }
  assert.equal((await ask('/api/archive/project', { confirm: true }, localSession)).status, 403)
  assert.equal((await ask('/api/vanaheim/deploy/demo', null, localSession)).status, 403)
  assert.equal((await ask('/api/vanaheim/deploy/demo', { confirm: true }, localSession)).status, 403)
  assert.equal((await ask('/api/tablet-ca', null, localSession)).status, 403)
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(root.validTo) + 1 })
  await tablet.refresh()
  assert.equal(tablet.status().state, 'rootDate')
  t.mock.timers.reset()
  const keyFile = join(dir, 'tablet-tls', 'authority', 'key.pem')
  const keyBackup = await readFile(keyFile)
  await rm(keyFile)
  await tablet.refresh()
  assert.equal(tablet.status().state, 'invalid')
  assert.equal(tablet.publicRoot(), undefined)
  await writeFile(keyFile, keyBackup, { mode: 0o600 })
  await tablet.refresh()
  assert.equal(tablet.status().local.fingerprint, root.fingerprint256)
  assert.equal(await configure({ tablet_host: 'bad,IP:example' }), 'hostname')
  assert.equal(await configure({ ssl: false }), 'disabled')
  assert.equal(tablet.publicRoot(), undefined)
  await writeFile(join(dir, 'fullchain.pem'), 'partial')
  assert.equal(await configure({}), 'missing')
  generate(dir, 2)
  assert.equal(await configure({ tablet_host: 'wrong.example' }), 'hostname')
  assert.equal(await configure({ certfile: '../bad.pem' }), 'invalid')
  assert.equal(await configure({}), 'ready')
  assert.equal(tablet.status().hostname, 'localhost')
  ca = await readFile(join(dir, 'fullchain.pem'))
  assert.equal((await ask('/')).status, 200)
  await assert.rejects(fetch('http://' + authority() + '/api/info'))
  assert.equal((await ask('/api/storage')).status, 401)
  assert.equal((await ask('/api/pair-code', {})).status, 401)
  const { code } = (await ingress(server, '/api/pair-code', 'POST')).data
  const { session } = (await ask('/api/pair', { code })).data
  assert.ok(session)
  assert.equal((await ask('/api/pair', { code })).status, 401)
  assert.equal((await ask('/api/info', null, session)).data.canPair, false)
  assert.equal((await ask('/api/info', null, session)).data.canReset, false)
  assert.equal((await ask('/api/storage/reset', { confirm: true }, session)).status, 403)
  assert.equal((await ask('/api/storage', { lang: 'nb', revisions: { lang: null } }, session)).status, 200)
  // The shared project is read-only for tablets; only Ingress may change it.
  assert.equal((await ask('/api/info', null, session)).data.canEdit, false)
  assert.equal((await ingress(server, '/api/info')).data.canEdit, true)
  const project = { lamp: 'light.demo_lamp', heater: 'climate.demo_heater', door: 'lock.demo_door',
    blind: 'cover.demo_blind', alarm: 'alarm_control_panel.demo_alarm',
    fan: 'fan.demo_showcase', speaker: 'media_player.demo_showcase', weather: 'weather.demo_home' }
  assert.equal((await ask('/api/storage', { bindings: project, revisions: { bindings: null } }, session, 'PUT')).status, 403)
  assert.equal((await ask('/api/storage', { lang: 'en', bindings: project, revisions: { lang: null, bindings: null } }, session, 'PUT')).status, 403)
  assert.equal((await ingress(server, '/api/storage', 'PUT', { bindings: project, revisions: { bindings: null } })).status, 200)
  assert.equal((await ask('/api/vanaheim/graphs/demo', { id: 'demo' }, session, 'PUT')).status, 403)
  assert.equal((await ask('/api/vanaheim/graphs/demo', { revision: null }, session, 'DELETE')).status, 403)
  assert.equal((await ask('/api/vanaheim/graphs/demo/snapshots', { reason: 'manual' }, session)).status, 403)
  assert.equal((await ask('/api/vanaheim/graphs', null, session)).status, 403, 'Blueprints are off on tablets by default')
  assert.equal((await ask('/api/tablet-sessions/revoke', { confirm: true }, session)).status, 403)
  assert.equal((await ask('/api/storage', null, session)).data.lang, 'nb')
  assert.equal((await ask('/api/tablet-ca', null, session)).status, 403)
  assert.equal((await ingress(server, '/api/tablet-ca')).status, 403)

  const url = 'wss://' + authority() + '/api/ha-ws'
  const denied = new WebSocket(url, { ca, origin: origin() })
  const [, response] = await once(denied, 'unexpected-response')
  assert.equal(response.statusCode, 401)
  response.destroy()
  const ws = new WebSocket(url, session, { ca, origin: origin() })
  const [auth] = await once(ws, 'message')
  assert.equal(JSON.parse(auth).type, 'auth_ok')
  // The mock upstream echoes what it receives, so an echo means "forwarded".
  const roundTrip = async message => {
    ws.send(typeof message === 'string' ? message : JSON.stringify(message))
    return JSON.parse((await once(ws, 'message'))[0].toString())
  }
  const denied403 = id => ({ id, type: 'result', success: false,
    error: { code: 'unauthorized', message: 'Not allowed with limited access' } })
  assert.deepEqual(await roundTrip({ id: 1, type: 'get_states' }), { id: 1, type: 'get_states' })
  assert.deepEqual(await roundTrip({ id: 2, type: 'subscribe_events', event_type: 'state_changed' }),
    { id: 2, type: 'subscribe_events', event_type: 'state_changed' })
  const toggle = { id: 3, type: 'call_service', domain: 'light', service: 'toggle', service_data: {},
    target: { entity_id: 'light.demo_lamp' } }
  assert.deepEqual(await roundTrip(toggle), toggle)
  const heat = { id: 4, type: 'call_service', domain: 'climate', service: 'set_temperature',
    service_data: { temperature: 21.5 }, target: { entity_id: 'climate.demo_heater' } }
  assert.deepEqual(await roundTrip(heat), heat)
  const generic = { id: 5, type: 'call_service', domain: 'homeassistant', service: 'toggle',
    service_data: {}, target: { entity_id: 'light.demo_lamp' } }
  assert.deepEqual(await roundTrip(generic), generic)
  const blind = { id: 6, type: 'call_service', domain: 'cover', service: 'set_cover_position',
    service_data: { position: 40 }, target: { entity_id: 'cover.demo_blind' } }
  assert.deepEqual(await roundTrip(blind), blind)
  for (const data of [{ brightness_pct: 40 }, { color_temp_kelvin: 2700 }, { hs_color: [225, 100] }, { effect: 'Candle' }]) {
    const glow = { id: 8, type: 'call_service', domain: 'light', service: 'turn_on', service_data: data,
      target: { entity_id: 'light.demo_lamp' } }
    assert.deepEqual(await roundTrip(glow), glow)
  }
  for (const [domain, service, service_data] of [
    ['fan', 'set_percentage', { percentage: 40 }],
    ['fan', 'oscillate', { oscillating: true }],
    ['fan', 'set_direction', { direction: 'reverse' }],
    ['fan', 'set_preset_mode', { preset_mode: 'Sleep' }],
    ['media_player', 'media_pause', {}],
    ['media_player', 'media_seek', { seek_position: 63 }],
    ['media_player', 'volume_set', { volume_level: 0.4 }],
    ['media_player', 'volume_mute', { is_volume_muted: true }],
    ['media_player', 'select_source', { source: 'Radio' }],
  ]) {
    const call = { id: 9, type: 'call_service', domain, service, service_data, target: { entity_id: `${domain}.demo_showcase` } }
    assert.deepEqual(await roundTrip(call), call)
  }
  const forecast = { id: 10, type: 'weather/subscribe_forecast', entity_id: 'weather.demo_home', forecast_type: 'hourly' }
  assert.deepEqual(await roundTrip(forecast), forecast)
  const traces = { id: 7, type: 'trace/list', domain: 'automation' }
  assert.deepEqual(await roundTrip(traces), denied403(7))
  const blocked = [
    { type: 'subscribe_events' },
    { type: 'subscribe_events', event_type: 'call_service' },
    // Ratatosk (device discovery, ZHA map and pairing) is Ingress-only.
    { type: 'subscribe_events', event_type: 'device_registry_updated' },
    { type: 'zha/devices' },
    { type: 'zha/topology/update' },
    { type: 'zha/devices/permit', duration: 254 },
    { type: 'config/device_registry/update', device_id: 'x', name_by_user: 'y' },
    { type: 'config/auth/create', name: 'x', group_ids: ['system-admin'] },
    { type: 'config/auth_provider/homeassistant/create', user_id: 'x', username: 'x', password: 'x' },
    { type: 'auth/long_lived_access_token', client_name: 'x', lifespan: 3650 },
    { type: 'execute_script', sequence: [{ action: 'homeassistant.stop' }] },
    { type: 'render_template', template: '{{ states }}' },
    { type: 'backup/delete', backup_id: 'x' },
    { type: 'fire_event', event_type: 'x' },
    { type: 'supervisor/api', endpoint: '/addons', method: 'get' },
    { type: 'call_service', domain: 'lock', service: 'unlock', target: { entity_id: 'lock.demo_door' } },
    { type: 'call_service', domain: 'homeassistant', service: 'toggle', target: { entity_id: 'lock.demo_door' } },
    { type: 'call_service', domain: 'lock', service: 'open', target: { entity_id: 'lock.demo_door' } },
    { type: 'call_service', domain: 'alarm_control_panel', service: 'alarm_disarm', service_data: { code: '1234' },
      target: { entity_id: 'alarm_control_panel.demo_alarm' } },
    { type: 'call_service', domain: 'homeassistant', service: 'toggle', target: { entity_id: 'alarm_control_panel.demo_alarm' } },
    { type: 'call_service', domain: 'cover', service: 'set_cover_position', service_data: { position: 40, entity_id: 'cover.x' },
      target: { entity_id: 'cover.demo_blind' } },
    ...[['fan', 'set_percentage', { percentage: 101 }], ['fan', 'oscillate', { oscillating: 'yes' }], ['fan', 'set_direction', { direction: 'up' }],
      ['media_player', 'play_media', { media_content_id: 'http://example.test/x', media_content_type: 'music' }],
      ['media_player', 'volume_set', { volume_level: 2 }], ['media_player', 'media_pause', { extra: 1 }],
      ['media_player', 'select_source', { source: ['x'] }]].map(([domain, service, service_data]) => (
      { type: 'call_service', domain, service, service_data, target: { entity_id: `${domain}.demo_showcase` } })),
    { type: 'call_service', domain: 'media_player', service: 'media_pause', target: { entity_id: 'media_player.not_in_project' } },
    { type: 'weather/subscribe_forecast', entity_id: 'weather.not_in_project', forecast_type: 'daily' },
    { type: 'weather/subscribe_forecast', entity_id: 'weather.demo_home', forecast_type: 'other' },
    { type: 'weather/subscribe_forecast', entity_id: 'light.demo_lamp', forecast_type: 'daily' },
    { type: 'call_service', domain: 'homeassistant', service: 'stop' },
    { type: 'call_service', domain: 'homeassistant', service: 'restart', target: { entity_id: 'light.demo_lamp' } },
    { type: 'call_service', domain: 'light', service: 'turn_on', target: { entity_id: 'light.not_in_project' } },
    { type: 'call_service', domain: 'light', service: 'turn_on', target: { area_id: 'kitchen' } },
    { type: 'call_service', domain: 'light', service: 'turn_on', target: { entity_id: 'light.demo_lamp', area_id: 'kitchen' } },
    { type: 'call_service', domain: 'light', service: 'turn_on', service_data: { entity_id: 'light.not_in_project' },
      target: { entity_id: 'light.demo_lamp' } },
    { type: 'call_service', domain: 'switch', service: 'turn_on', target: { entity_id: 'light.demo_lamp' } },
    ...[{ brightness_pct: 101 }, { brightness_pct: '40' }, { hs_color: [1, 2, 3] }, { hs_color: [{}, 1] }, { effect: ['x'] },
      { profile: 'x' }].map(service_data => ({ type: 'call_service', domain: 'light', service: 'turn_on', service_data,
      target: { entity_id: 'light.demo_lamp' } })),
    { type: 'call_service', domain: 'homeassistant', service: 'turn_on', service_data: { brightness_pct: 40 },
      target: { entity_id: 'light.demo_lamp' } },
    { type: 'call_service', domain: 'light', service: 'turn_off', service_data: { brightness_pct: 40 },
      target: { entity_id: 'light.demo_lamp' } },
    { type: 'call_service', domain: 'light', service: 'toggle', target: { entity_id: 'light.demo_lamp' }, return_response: true },
    { type: 'call_service', domain: 'climate', service: 'set_temperature', service_data: { temperature: { x: 1 } },
      target: { entity_id: 'climate.demo_heater' } },
  ]
  let id = 100
  for (const message of blocked) {
    id++
    assert.deepEqual(await roundTrip({ id, ...message }), denied403(id), JSON.stringify(message))
  }
  // Ingress is open to every Home Assistant user, but only admins get full access.
  for (const user of ['demo-user', 'demo-inactive', 'unknown', 'demo-admin, demo-user', null]) {
    const as = (path, method, body) => ingress(server, path, method, body, user)
    const info = (await as('/api/info')).data
    assert.deepEqual([info.canEdit, info.canPair, info.canReset, info.canDeploy], [false, false, false, false])
    assert.equal((await as('/api/storage')).status, 200)
    assert.equal((await as('/api/storage', 'PUT', { bindings: {}, revisions: { bindings: null } })).status, 403)
    assert.equal((await as('/api/storage/reset', 'POST', { confirm: true })).status, 403)
    assert.equal((await as('/api/energy/reset', 'POST', { confirm: true })).status, 403)
    assert.equal((await as('/api/tablet-sessions/revoke', 'POST', { confirm: true })).status, 403)
    assert.equal((await as('/api/pair-code', 'POST')).status, 404)
    assert.equal((await as('/api/tablet-ca')).status, 403)
    assert.equal((await as('/api/archive/status')).status, 403)
    assert.equal((await as('/api/vanaheim/deploy/demo')).status, 403)
    assert.equal((await as('/api/vanaheim/graphs/demo', 'PUT', { id: 'demo' })).status, 403)
  }
  // Real sockets, presented as the Supervisor's address, cover the Ingress WebSocket bridge.
  server.on('connection', socket => Object.defineProperty(socket, 'remoteAddress', { value: '172.30.32.2' }))
  server.listen(0, loopback)
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const bridge = async user => {
    const client = new WebSocket('ws://' + loopback + ':' + server.address().port + '/api/ha-ws',
      { headers: { 'x-remote-user-id': user } })
    t.after(() => client.terminate())
    assert.equal(JSON.parse((await once(client, 'message'))[0]).type, 'auth_ok')
    return async message => {
      client.send(JSON.stringify(message))
      return JSON.parse((await once(client, 'message'))[0])
    }
  }
  const unlock = { id: 1, type: 'call_service', domain: 'lock', service: 'unlock', target: { entity_id: 'lock.demo_door' } }
  const admin = await bridge('demo-admin')
  assert.deepEqual(await admin(unlock), unlock)
  const member = await bridge('demo-user')
  assert.deepEqual(await member(unlock), denied403(1))
  assert.deepEqual(await member({ id: 2, type: 'config/auth/list' }), denied403(2))
  assert.deepEqual(await member(toggle), toggle)

  // Administrators can narrow what those users see and control. Open connections follow at once.
  const put = (body, user) => ingress(server, '/api/storage', 'PUT', body, user)
  const view = (id, entityId) => ({ id, name: id, cards: [{ id: id + '-card', type: 'entity', entityId }] })
  const views = [view('open', 'light.demo_open'), view('secret', 'light.demo_secret')]
  const floor = { rooms: [], nodes: [{ entityId: 'light.demo_floor' }] }
  assert.equal((await put({ layout: { setupDone: true, views }, floorplan: floor,
    revisions: { layout: null, floorplan: null } })).status, 200)
  const lamp = (id, entityId) => ({ id, type: 'call_service', domain: 'light', service: 'turn_on', target: { entity_id: entityId } })
  assert.deepEqual(await member(lamp(10, 'light.demo_secret')), lamp(10, 'light.demo_secret'))
  assert.equal((await ingress(server, '/api/info')).data.limits, undefined)
  const choice = { hiddenModules: ['floorplan', 'activity'], hiddenViews: ['secret'], controls: ['light'] }
  for (const bad of [null, {}, { ...choice, controls: ['lock'] }, { ...choice, hiddenModules: ['mimir'] },
    { ...choice, controls: ['light', 'light'] }, { ...choice, hiddenViews: [1] }, { ...choice, extra: true }]) {
    assert.equal((await put({ userAccess: bad, revisions: { userAccess: null } })).status, 400, JSON.stringify(bad))
  }
  assert.equal((await put({ userAccess: choice, revisions: { userAccess: null } }, 'demo-user')).status, 403)
  assert.equal((await ask('/api/storage', { userAccess: choice, revisions: { userAccess: null } }, session, 'PUT')).status, 403)
  const savedChoice = await put({ userAccess: choice, revisions: { userAccess: null } })
  assert.equal(savedChoice.status, 200)
  assert.deepEqual((await ingress(server, '/api/info', 'GET', undefined, 'demo-user')).data.limits,
    { hiddenModules: choice.hiddenModules, controls: choice.controls })
  assert.deepEqual((await ask('/api/info', null, session)).data.limits.hiddenModules, ['load', 'vanaheim', 'heimdall', 'activity'])
  const seen = (await ingress(server, '/api/storage', 'GET', undefined, 'demo-user')).data
  assert.deepEqual(seen.layout.views.map(v => v.id), ['open'])
  assert.equal(seen.floorplan, undefined)
  assert.equal(seen.userAccess, undefined)
  const full = (await ingress(server, '/api/storage')).data
  assert.deepEqual([full.layout.views.length, full.floorplan, full.userAccess], [2, floor, choice])
  const onTablet = (await ask('/api/storage', null, session)).data
  assert.deepEqual([onTablet.layout.views.length, onTablet.floorplan, onTablet.userAccess], [2, floor, undefined])
  assert.deepEqual(await member(lamp(11, 'light.demo_open')), lamp(11, 'light.demo_open'))
  assert.deepEqual(await member(lamp(12, 'light.demo_secret')), denied403(12))
  assert.deepEqual(await member(lamp(13, 'light.demo_floor')), denied403(13))
  assert.deepEqual(await member({ ...heat, id: 14 }), denied403(14))
  assert.deepEqual(await member({ ...generic, id: 15, target: { entity_id: 'climate.demo_heater' } }), denied403(15))
  assert.deepEqual(await member({ id: 16, type: 'logbook/get_events' }), denied403(16))
  assert.deepEqual(await member({ id: 17, type: 'trace/list' }), { id: 17, type: 'trace/list' })
  assert.deepEqual(await roundTrip({ ...heat, id: 18 }), { ...heat, id: 18 })
  assert.deepEqual(await roundTrip(lamp(19, 'light.demo_secret')), lamp(19, 'light.demo_secret'))
  assert.equal((await ingress(server, '/api/vanaheim/graphs', 'GET', undefined, 'demo-user')).status, 200)
  // Hiding everything leaves an empty overview and closes graphs and traces.
  assert.equal((await put({ userAccess: { hiddenModules: ['vanaheim', 'heimdall', 'activity'], hiddenViews: ['open', 'secret'], controls: [] },
    revisions: { userAccess: savedChoice.data.revisions.userAccess } })).status, 200)
  assert.deepEqual((await ingress(server, '/api/storage', 'GET', undefined, 'demo-user')).data.layout.views.map(v => v.cards), [[]])
  assert.equal((await ingress(server, '/api/vanaheim/graphs', 'GET', undefined, 'demo-user')).status, 403)
  assert.equal((await ingress(server, '/api/vanaheim/graphs/demo', 'GET', undefined, 'demo-user')).status, 403)
  assert.equal((await ask('/api/vanaheim/graphs', null, session)).status, 403)
  assert.deepEqual(await member({ id: 20, type: 'trace/list' }), denied403(20))
  assert.deepEqual(await member({ ...toggle, id: 21 }), denied403(21))

  // Raw text, batched arrays, auth frames and binary frames are dropped without forwarding.
  ws.send('test')
  ws.send(JSON.stringify([{ id: 200, type: 'call_service', domain: 'lock', service: 'unlock' }]))
  ws.send(JSON.stringify({ type: 'auth', access_token: 'x' }))
  ws.send(Buffer.from(JSON.stringify({ id: 201, type: 'get_states' })), { binary: true })
  assert.deepEqual(await roundTrip({ id: 202, type: 'ping' }), { id: 202, type: 'ping' })
  // Revoking tablet sessions from Ingress closes live bridges immediately.
  const revokedWs = new WebSocket(url, session, { ca, origin: origin() })
  await once(revokedWs, 'message')

  assert.equal((await ingress(server, '/api/tablet-sessions/revoke', 'POST', { confirm: false })).status, 400)
  const revokedClosed = Promise.all([once(revokedWs, 'close'), once(ws, 'close')])
  assert.equal((await ingress(server, '/api/tablet-sessions/revoke', 'POST', { confirm: true })).status, 200)
  await revokedClosed
  assert.deepEqual(await member({ id: 3, type: 'ping' }), { id: 3, type: 'ping' }, 'revoking tablets keeps Ingress users connected')
  assert.equal((await ask('/api/info', null, session)).status, 401)
  const second = (await ingress(server, '/api/pair-code', 'POST')).data.code
  const session2 = (await ask('/api/pair', { code: second })).data.session
  const ws2 = new WebSocket(url, session2, { ca, origin: origin() })
  await once(ws2, 'message')

  const oldExpiry = tablet.status().expiresAt
  generate(dir, 45)
  await tablet.refresh()
  assert.ok(tablet.status().expiresAt > oldExpiry)
  ca = await readFile(join(dir, 'fullchain.pem'))
  assert.equal((await ask('/api/info', null, session2)).status, 200)
  const closed = once(ws2, 'close')
  t.mock.timers.enable({ apis: ['Date'], now: tablet.status().expiresAt + 1 })
  await tablet.refresh()
  await closed
  assert.equal(tablet.status().state, 'expired')
  t.mock.timers.reset()
  await writeFile(join(dir, 'privkey.pem'), 'invalid')
  assert.equal(await configure({}), 'invalid')
  assert.equal(await configure({ ssl: false }), 'disabled')
  assert.equal((await ingress(server, '/api/storage')).data.lang, 'nb')
  assert.equal((await ingress(server, '/api/storage/reset', 'POST', { confirm: true })).status, 200)
  assert.deepEqual((await ingress(server, '/api/storage')).data, { updatedAt: null, revisions: {}, powerLimit: { limitKw: null } })
  // Restore valid certificate, re-enable TLS and verify previous tablet session was revoked by reset
  generate(dir, 45)
  ca = await readFile(join(dir, 'fullchain.pem'))
  assert.equal(await configure({ ssl: true }), 'ready')
  assert.equal((await ask('/api/info', null, session2)).status, 401)
  await rm(join(dir, 'fullchain.pem'))
  await rm(join(dir, 'privkey.pem'))
  assert.equal(await configure({}), 'missing')
  assert.equal(await configure({ ssl: false }), 'disabled')
})
