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

const loopback = '127.0.0.1'

function generate(dir, days) {
  execFileSync(process.env.OPENSSL ?? 'openssl', [
    'req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', String(days),
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-keyout', 'privkey.pem', '-out', 'fullchain.pem',
  ], { cwd: dir, windowsHide: true, stdio: 'pipe' })
}

// Simulate a request received from the Supervisor without exposing a real Ingress port.
function ingress(server, url, method = 'GET', body) {
  return new Promise(resolve => {
    const req = {
      method,
      url,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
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
  mock.on('connection', ws => {
    ws.send(JSON.stringify({ type: 'auth_required' }))
    ws.once('message', text => {
      assert.equal(JSON.parse(text).access_token, secret)
      ws.send(JSON.stringify({ type: 'auth_ok' }))
      ws.on('message', data => ws.send(data.toString()))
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
  function ask(path, body, session) {
    return new Promise((resolve, reject) => {
      const req = https.request(origin() + path, {
        ca, agent: false, method: body ? 'POST' : 'GET',
        headers: { origin: origin(), 'content-type': 'application/json', ...(session && { 'x-yggdrasil-session': session }) },
      }, res => {
        assert.ok(res.socket.authorized)
        assert.ok(['TLSv1.2', 'TLSv1.3'].includes(res.socket.getProtocol()))
        let text = ''
        res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({ status: res.statusCode, data: path === '/' || !text ? text : JSON.parse(text) }))
      })
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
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
  ws.send('test')
  assert.equal((await once(ws, 'message'))[0].toString(), 'test')

  const oldExpiry = tablet.status().expiresAt
  generate(dir, 45)
  await tablet.refresh()
  assert.ok(tablet.status().expiresAt > oldExpiry)
  ca = await readFile(join(dir, 'fullchain.pem'))
  assert.equal((await ask('/api/info', null, session)).status, 200)
  const closed = once(ws, 'close')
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
  assert.deepEqual((await ingress(server, '/api/storage')).data, { updatedAt: null, revisions: {} })
  // Restore valid certificate, re-enable TLS and verify previous tablet session was revoked by reset
  generate(dir, 45)
  ca = await readFile(join(dir, 'fullchain.pem'))
  assert.equal(await configure({ ssl: true }), 'ready')
  assert.equal((await ask('/api/info', null, session)).status, 401)
  await rm(join(dir, 'fullchain.pem'))
  await rm(join(dir, 'privkey.pem'))
  assert.equal(await configure({}), 'missing')
  assert.equal(await configure({ ssl: false }), 'disabled')
})
