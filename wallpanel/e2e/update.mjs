// Updates a real app on a running emulator from a real Yggdrasil Home server, the way a wall tablet does it.
// Usage: node wallpanel/e2e/update.mjs <old debug apk> <new debug apk>. Needs adb on PATH.
// It installs and replaces the app on the only connected device, so it refuses anything but an emulator.

import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { createHash, randomUUID, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const server = new URL('../../yggdrasil_home/server/', import.meta.url)
const { WebSocketServer } = createRequire(server)('ws')
const [oldApk, newApk] = process.argv.slice(2)
const app = 'no.yggdrasil.wallpanel'
const host = '10.0.2.2' // the emulator's name for this computer
const adb = (...args) => execFileSync('adb', ['-e', ...args], { encoding: 'utf8' }).trim()
const pause = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000))
const installed = () => Number(/versionCode=(\d+)/.exec(adb('shell', 'dumpsys', 'package', app))?.[1])
const until = async (what, seconds, check) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(2)) if (await check()) return
  throw new Error('Timed out: ' + what)
}

const dir = await mkdtemp(join(tmpdir(), 'wallpanel-e2e-'))
const mock = new WebSocketServer({ host: '127.0.0.1', port: 0 })
await once(mock, 'listening')
mock.on('connection', ws => {
  ws.send(JSON.stringify({ type: 'auth_required' }))
  ws.once('message', () => {
    ws.send(JSON.stringify({ type: 'auth_ok' }))
    ws.on('message', data => {
      const { id, type } = JSON.parse(data)
      const result = type === 'config/auth/list' ? [{ id: 'demo-admin', is_active: true, group_ids: ['system-admin'] }] : null
      ws.send(JSON.stringify({ id, type: 'result', success: true, result }))
    })
  })
})
const bytes = await readFile(newApk)
await copyFile(newApk, join(dir, 'wallpanel.apk'))
await writeFile(join(dir, 'wallpanel.json'), JSON.stringify({
  versionCode: 9, versionName: '0.2.1', size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'), url: 'https://github.com/example/app.apk',
}))
await writeFile(join(dir, 'options.json'), JSON.stringify({ tablet_host: host }))
// The same child process as in the server's own restart test.
const child = fork(fileURLToPath(new URL('devices.test.mjs', server)), ['serve'], {
  env: { ...process.env, NODE_ENV: 'production', SUPERVISOR_TOKEN: '', DATA_DIR: dir, SSL_DIR: dir, WALLPANEL_DIR: dir,
    TABLET_PORT: '0', HA_URL: 'http://127.0.0.1:' + mock.address().port, HA_TOKEN: randomUUID() },
})

try {
  const [ports] = await once(child, 'message')
  assert.equal(ports.state, 'ready')
  const ingress = (path, body) => fetch(`http://127.0.0.1:${ports.ingress}/api/${path}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    // The server closes idle connections, so each request gets its own.
    headers: { 'x-remote-user-id': 'demo-admin', 'content-type': 'application/json', connection: 'close' },
  })
  const tablet = async () => (await (await ingress('tablet-devices')).json()).devices[0]
  const ca = Buffer.from(await (await ingress('tablet-ca')).arrayBuffer())
  const { code } = await (await ingress('pair-code', {})).json()
  const session = await new Promise((resolve, reject) => {
    const req = https.request({
      host: '127.0.0.1', port: ports.tablet, path: '/api/pair', method: 'POST', ca: new X509Certificate(ca).toString(),
      checkServerIdentity: () => undefined, headers: { 'content-type': 'application/json' },
    }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve(JSON.parse(text).session))
    })
    req.on('error', reject)
    req.end(JSON.stringify({ code, name: 'Emulator' }))
  })

  console.log('Android', adb('shell', 'getprop', 'ro.build.version.release'))
  adb('install', oldApk)
  adb('shell', 'am', 'broadcast', '-n', app + '/.DebugSetup', '--es', 'address', `${host}:${ports.tablet}`,
    '--es', 'session', session, '--es', 'ca', ca.toString('base64'))
  adb('shell', 'am', 'start', '-n', app + '/.MainActivity')
  await until('contact with the server', 60, async () => (await tablet()).app?.version === '0.2.0')

  assert.equal(typeof (await tablet()).battery.percent, 'number')
  // Home screen, as on most walls. That is not a way back: Android refuses an app that opens itself after an update.
  adb('shell', 'cmd', 'role', 'add-role-holder', 'android.app.role.HOME', app)
  assert.match(adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME'), /yggdrasil/)
  // Without a way back the panel must not disappear, and without the permission Android would ask. Nothing happens.
  assert.equal((await tablet()).app.update, 'manual')
  assert.equal((await ingress('tablet-devices/update', { id: (await tablet()).id, confirm: true })).status, 409)
  await pause(25)
  assert.equal(installed(), 8, 'must not update before it can open itself again')
  adb('shell', 'appops', 'set', app, 'SYSTEM_ALERT_WINDOW', 'allow')
  adb('shell', 'input', 'tap', '300', '300')
  await pause(25)
  assert.equal((await tablet()).app.update, 'manual', 'must not try before it may install')
  assert.equal(installed(), 8)
  console.log('Waits until it may install and can open itself again')

  // What the user allows in Android's settings, from the button in the app.
  adb('shell', 'appops', 'set', app, 'REQUEST_INSTALL_PACKAGES', 'allow')
  adb('shell', 'input', 'tap', '300', '300') // wakes the panel, which then asks the server at once
  await until('the ability to update alone', 30, async () => (await tablet()).app.update === 'auto')
  await until('the update', 90, () => installed() === 9)
  console.log('Updated without a confirmation')

  // The new version opens by itself and is still paired.
  await until('contact after the update', 60, async () => (await tablet()).app.version === '0.2.1')
  assert.match(adb('shell', 'dumpsys', 'activity', 'activities'), /ResumedActivity.*no\.yggdrasil\.wallpanel/)
  console.log('Opened by itself, still paired')
} catch (error) {
  console.error(adb('logcat', '-d', '-s', 'WallPanel:*', 'PackageInstaller:*', 'PackageInstallerSession:*', 'AndroidRuntime:*', 'PackageManager:*').slice(-8000))
  throw error
} finally {
  child.kill('SIGKILL')
  mock.close()
  await rm(dir, { recursive: true, force: true }).catch(() => {})
}
process.exit(0)
