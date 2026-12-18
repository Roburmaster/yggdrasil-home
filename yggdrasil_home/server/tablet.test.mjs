import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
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
      end(data) { resolve({ status: this.status, data: data && JSON.parse(data) }) },
    })
  })
}

test('TLS tablet, pairing, WSS bridge, certificate renewal and failure isolation', { timeout: 30000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-tls-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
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
    TABLET_PORT: '8099',
  })
  const { server, tablet } = await import('./index.mjs')
  t.after(() => tablet.close())
  const configure = async options => {
    await writeFile(join(dir, 'options.json'), JSON.stringify(options))
    await tablet.refresh()
    return tablet.status().state
  }
  assert.equal(await configure({}), 'missing')
  assert.equal((await ingress(server, '/api/info')).status, 200)
  assert.equal((await ingress(server, '/api/pair-code', 'POST')).status, 404)
  generate(dir, 2)
  assert.equal(await configure({ tablet_host: 'wrong.example' }), 'hostname')
  assert.equal(await configure({ certfile: '../bad.pem' }), 'invalid')
  assert.equal(await configure({}), 'ready')
  assert.equal(tablet.status().hostname, 'localhost')
  const authority = loopback + ':8099'
  const origin = 'https://' + authority
  let ca = await readFile(join(dir, 'fullchain.pem'))
  function ask(path, body, session) {
    return new Promise((resolve, reject) => {
      const req = https.request(origin + path, {
        ca, agent: false, method: body ? 'POST' : 'GET',
        headers: { origin, 'content-type': 'application/json', ...(session && { 'x-yggdrasil-session': session }) },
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

  assert.equal((await ask('/')).status, 200)
  await assert.rejects(fetch('http://' + authority + '/api/info'))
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

  const url = 'wss://' + authority + '/api/ha-ws'
  const denied = new WebSocket(url, { ca, origin })
  const [, response] = await once(denied, 'unexpected-response')
  assert.equal(response.statusCode, 401)
  response.destroy()
  const ws = new WebSocket(url, session, { ca, origin })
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
  assert.equal(await configure({ ssl: false }), 'disabled')
})
