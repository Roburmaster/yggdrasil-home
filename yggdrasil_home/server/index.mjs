import { openHistory } from './history.mjs'
import { createRecovery } from './recovery.mjs'
import { createTablet } from './tablet.mjs'
import { createLanLookup } from './lanAddress.mjs'
import { createAccess } from './access.mjs'
import { createDevices, deviceName } from './devices.mjs'
import { createAdminLookup } from './haUsers.mjs'
import { createStorage, NO_POWER_LIMIT } from './storage.mjs'
import { createVanaheimStorage, isValidGraphId } from './vanaheimStorage.mjs'
import { createVanaheimDeployer } from './vanaheimDeploy.mjs'
import { createEnergyEngine, createHaEnergyCollector } from './energyEngine.mjs'
import { checkLimitedMessage, projectEntities } from './wsPolicy.mjs'
import { canSee, controlDomains, tabletProfile, userAccess, visibleProject } from './userAccess.mjs'
import { createViewLocks, validPin, validViewId } from './viewLocks.mjs'
import { loadWallpanel, reportedApp } from './wallpanel.mjs'
import { createCharging, createPlugSwitch, reportedBattery, validPlug } from './charging.mjs'
import { createHash } from 'node:crypto'
import http from 'node:http'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(__dirname, '..', 'data')
const STATE_FILE = path.join(DATA_DIR, 'yggdrasil-state.json')
const ENERGY_FILE = path.join(DATA_DIR, 'yggdrasil-energy.json')
const RELEASE = { version: '0.1.3-alpha.12' } // kept in step by release.ps1
const MAX_BODY_BYTES = 16 * 1024 * 1024 // 16 MB (støtter opplastede plantegningsbilder)
const MAX_PAIR_BODY_BYTES = 4096 // pairing is unauthenticated: keep it tiny
const MAX_WS_CLIENT_PAYLOAD = 256 * 1024

// Statisk frontend-mappe: ./public inne i Docker, ellers ../frontend/dist ved lokal kjøring
const PUBLIC_DIR = existsSync(path.join(__dirname, 'public'))
  ? path.join(__dirname, 'public')
  : path.resolve(__dirname, '..', 'frontend', 'dist')

// HAOS Supervisor API (automatisk tilgjengelig når homeassistant_api: true)
const SUPERVISOR_TOKEN = process.env.SUPERVISOR_TOKEN ?? ''
const ENV_HA_URL = process.env.HA_URL ?? ''
const ENV_HA_TOKEN = process.env.HA_TOKEN ?? ''

function getUpstreamConfig() {
  if (SUPERVISOR_TOKEN) {
    return {
      wsUrl: 'ws://supervisor/core/websocket',
      restBaseUrl: 'http://supervisor/core/api',
      token: SUPERVISOR_TOKEN,
      managedBy: 'haos_supervisor',
    }
  }
  if (ENV_HA_URL && ENV_HA_TOKEN) {
    const clean = ENV_HA_URL.trim().replace(/\/+$/, '')
    const wsUrl = clean.startsWith('https://')
      ? `wss://${clean.slice('https://'.length)}/api/websocket`
      : clean.startsWith('http://')
        ? `ws://${clean.slice('http://'.length)}/api/websocket`
        : `ws://${clean}/api/websocket`
    const restBaseUrl = clean.startsWith('https://') || clean.startsWith('http://')
      ? `${clean}/api`
      : `http://${clean}/api`
    return {
      wsUrl,
      restBaseUrl,
      token: ENV_HA_TOKEN.trim(),
      managedBy: 'server_env',
    }
  }
  return null
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
}

const supervised = Boolean(SUPERVISOR_TOKEN) || process.env.NODE_ENV === 'production'
const PORT = Number.parseInt(process.env.PORT ?? (supervised ? '8100' : '8099'), 10)
const devices = createDevices(path.join(DATA_DIR, 'tablet-devices.json'))
const charging = createCharging({ devices, switchPlug: createPlugSwitch(getUpstreamConfig) })
const viewLocks = createViewLocks(path.join(DATA_DIR, 'view-locks.json'))
const access = createAccess(supervised, createAdminLookup(getUpstreamConfig), devices)
const storage = createStorage(STATE_FILE)
const vanaheim = createVanaheimStorage(path.join(DATA_DIR, 'vanaheim'))
const vanaheimDeployer = createVanaheimDeployer({ getUpstreamConfig })
const energy = createEnergyEngine(ENERGY_FILE, {
  persistIntervalMs: Number.parseInt(process.env.ENERGY_PERSIST_MS ?? '30000', 10),
})
const history = await openHistory(DATA_DIR)
export const closeHistory = history.close
const recovery = createRecovery(DATA_DIR, storage, vanaheim, history)
const energyCollector = createHaEnergyCollector({
  getUpstreamConfig,
  storage,
  energyEngine: energy,
  history,
})
await fs.mkdir(DATA_DIR, { recursive: true })
await devices.load()
await viewLocks.load()
const wallpanel = await loadWallpanel(process.env.WALLPANEL_DIR ?? path.join(__dirname, 'wallpanel'))

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('Body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
    req.on('error', reject)
  })
}

async function serveStaticFile(reqPath, res) {
  let cleanPath
  try {
    cleanPath = decodeURIComponent(reqPath)
  } catch {
    res.writeHead(400).end()
    return
  }
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '')
  const resolved = path.resolve(PUBLIC_DIR, rel)

  // Hindre path traversal utenfor PUBLIC_DIR
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  let filePath = resolved
  if (!existsSync(filePath)) {
    // SPA fallback til index.html
    filePath = path.join(PUBLIC_DIR, 'index.html')
    if (!existsSync(filePath)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Frontend er ikke bygget ennå. Kjør npm run build i frontend/.')
      return
    }
  }

  const ext = path.extname(filePath).toLowerCase()
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream'
  const isHashedAsset = rel.startsWith('assets/')

  try {
    const buf = await fs.readFile(filePath)
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    res.end(buf)
  } catch {
    res.writeHead(500)
    res.end('Internal server error')
  }
}

// Paired tablets (port 8099) and non-admin Ingress users may read the shared project
// but never change it, except for the UI language. Home Assistant admins may edit.
function readOnly(req) {
  return supervised && !access.trusted(req)
}

// Home Assistant users on Ingress who are not administrators.
function ordinaryUser(req) {
  return access.fromIngress(req) && !access.trusted(req)
}

// What a client with limited access may see and do.
function limitedAccess(req, state) {
  return ordinaryUser(req) ? userAccess(state) : tabletProfile(state, req.device?.id)
}

// Identifies a client with limited access for as long as a view stays unlocked.
function lockClient(req) {
  if (ordinaryUser(req)) return 'user:' + req.headers['x-remote-user-id']
  return req.device ? 'device:' + req.device.id : 'session:' + access.sessionKey(req)
}

function limitedProject(req, state) {
  if (!viewLocks.available()) throw new Error('View locks unavailable')
  const client = lockClient(req)
  return visibleProject(state, limitedAccess(req, state), id => viewLocks.closed(client, id))
}

// Changes when the page should load again: another project, other access, other PINs or
// another version of the add-on. The language is left out, because tablets may change it.
function projectRevision(state) {
  const { layout, floorplan, bindings, userAccess: users, tabletAccess, powerLimit, theme } = state.revisions
  return createHash('sha256')
    .update(JSON.stringify([RELEASE.version, layout, floorplan, bindings, users, tabletAccess, powerLimit, theme, viewLocks.revision()]))
    .digest('hex')
}

// Open /api/ha-ws bridges that belong to paired tablets, with the device id for named
// devices. Revoking access also cuts these live connections.
const tabletSockets = new Map()

async function revokeTablets() {
  access.clearSessions()
  void charging.releaseAll()
  for (const { id } of devices.list()) charging.forget(id)
  const stored = devices.clear()
  for (const ws of tabletSockets.keys()) ws.terminate()
  tabletSockets.clear()
  await stored
}

async function revokeDevice(id) {
  void charging.release(devices.plug(id))
  charging.forget(id)
  const removed = devices.remove(id)
  updateRequests.delete(id)
  for (const [ws, device] of tabletSockets) if (device === id) ws.terminate()
  return removed
}

// Tablets an administrator has asked to update. Kept in memory: after a restart, ask again.
const updateRequests = new Set()

function deviceList() {
  const connected = new Set(tabletSockets.values())
  return devices.list().map(device => ({
    ...device, connected: connected.has(device.id), updating: updateRequests.has(device.id), ...charging.info(device.id),
  }))
}

// The app release in this add-on, for administrators and for the app itself.
function wallpanelInfo(req) {
  const app = reportedApp(req.headers['x-yggdrasil-app'])
  if (req.device && app) {
    devices.report(req.device.id, app)
    if (app.version === wallpanel?.release.versionName) updateRequests.delete(req.device.id)
    const battery = reportedBattery(req.headers['x-yggdrasil-battery'])
    if (battery) void charging.report(req.device.id, battery)
  }
  if (!wallpanel || (!app && !access.trusted(req))) return undefined
  return { ...wallpanel.release, requested: Boolean(req.device) && updateRequests.has(req.device.id) }
}

async function handleRequest(req, res) {
  if (supervised && !req.socket.encrypted && !access.fromIngress(req)) {
    res.writeHead(401).end()
    return
  }
  const urlPath = (req.url ?? '/').split('?')[0]
  if (urlPath.startsWith('/api/') && access.fromIngress(req)) await access.identify(req)

  if (urlPath === '/api/pair' && req.method === 'POST' && supervised && req.socket.encrypted && access.sameOrigin(req)) {
    let code
    let name
    try {
      const body = await readJsonBody(req, MAX_PAIR_BODY_BYTES)
      code = body.code
      if (body.name !== undefined) name = deviceName(body.name)
    } catch {
      name = null
    }
    if (name === null) {
      sendJson(res, 400, { ok: false })
      return
    }
    if (name === undefined) {
      const session = access.redeem(code)
      sendJson(res, session ? 200 : 401, { session })
      return
    }
    // Checked first, so that a storage problem does not use up the code.
    if (!devices.available()) {
      sendJson(res, 503, { ok: false })
      return
    }
    try {
      const paired = await access.redeemDevice(code, name)
      if (paired) history.event('tablet_paired')
      sendJson(res, paired ? 200 : 401, paired ? { session: paired.key, device: paired.device } : { session: null })
    } catch (error) {
      history.event('storage_error')
      console.error('Tablet pairing not saved:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath.startsWith('/api/') && !access.authorized(req)) {
    sendJson(res, access.undecided(req) ? 503 : 401, { ok: false })
    return
  }

  // A named device replaces its own key. The old one works until the new one has been used.
  if (urlPath === '/api/tablet-key/rotate') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!req.device) {
      sendJson(res, 403, { ok: false })
      return
    }
    try {
      sendJson(res, 200, { session: await devices.rotate(req.device.id) })
    } catch (error) {
      console.error('Tablet key not saved:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/tablet-devices' && req.method === 'GET') {
    if (!supervised || !access.trusted(req)) sendJson(res, 403, { ok: false })
    else if (!devices.available()) sendJson(res, 503, { ok: false })
    else sendJson(res, 200, { devices: deviceList() })
    return
  }

  if (urlPath === '/api/tablet-devices/revoke') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!supervised || !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req).catch(() => null)
    if (body?.confirm !== true || typeof body.id !== 'string') {
      sendJson(res, 400, { ok: false })
      return
    }
    try {
      const removed = await revokeDevice(body.id)
      if (removed) history.event('tablet_revoked')
      sendJson(res, removed ? 200 : 404, { ok: removed })
    } catch (error) {
      history.event('storage_error')
      console.error('Tablet revocation not saved:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  // The tablet installs the update itself, when nobody is using it.
  if (urlPath === '/api/tablet-devices/update') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!supervised || !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req, MAX_PAIR_BODY_BYTES).catch(() => null)
    if (body?.confirm !== true || typeof body.id !== 'string') {
      sendJson(res, 400, { ok: false })
      return
    }
    const device = devices.list().find(device => device.id === body.id)
    if (!device || !wallpanel) sendJson(res, 404, { ok: false })
    else if (device.app?.update !== 'auto') sendJson(res, 409, { ok: false })
    else {
      updateRequests.add(device.id)
      sendJson(res, 200, { ok: true })
    }
    return
  }

  // The smart plug that keeps the battery of a tablet between two limits.
  if (urlPath === '/api/tablet-devices/charging') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!supervised || !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req, MAX_PAIR_BODY_BYTES).catch(() => null)
    if (body?.confirm !== true || typeof body.id !== 'string' || (body.plug !== null && !validPlug(body.plug))) {
      sendJson(res, 400, { ok: false })
      return
    }
    const known = devices.list()
    if (!known.some(device => device.id === body.id)) sendJson(res, 404, { ok: false })
    // Two tablets on one plug would switch it back and forth.
    else if (body.plug && known.some(({ id }) => id !== body.id && devices.plug(id) === body.plug)) sendJson(res, 409, { ok: false })
    else {
      try {
        await charging.choose(body.id, body.plug)
        sendJson(res, 200, { ok: true })
      } catch (error) {
        history.event('storage_error')
        console.error('Tablet charging not saved:', error.code ?? error.name)
        sendJson(res, 503, { ok: false })
      }
    }
    return
  }

  // Public software, but only for those who are signed in: a browser that has not been told to
  // trust the household certificate should not be taught to click past the warning for it.
  if (urlPath === '/api/wallpanel/apk') {
    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }
    if (!wallpanel) {
      sendJson(res, 404, { ok: false })
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': wallpanel.bytes.length,
      'Content-Disposition': `attachment; filename="YggdrasilWallPanel-${wallpanel.release.versionName}.apk"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    })
    res.end(wallpanel.bytes)
    return
  }

  if (urlPath === '/api/pair-code' && req.method === 'POST' && supervised && access.trusted(req) && tablet.status().state === 'ready') {
    sendJson(res, 200, { code: access.issue() })
    return
  }

  if (urlPath === '/api/tablet-sessions/revoke') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!supervised || !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req).catch(() => null)
    if (body?.confirm !== true) {
      sendJson(res, 400, { ok: false })
      return
    }
    try {
      await revokeTablets()
      history.event('tablets_revoked')
      sendJson(res, 200, { ok: true })
    } catch (error) {
      history.event('storage_error')
      console.error('Tablet revocation not saved:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/tablet-ca' && req.method === 'GET') {
    const der = supervised && access.trusted(req) && tablet.publicRoot()
    if (!der) {
      res.writeHead(403).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="yggdrasil-home-ca.cer"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    })
    res.end(der)
    return
  }

  // 1. Server- og HAOS-status
  if (urlPath === '/api/info' && req.method === 'GET') {
    const upstream = getUpstreamConfig()
    let limits
    let panel
    let project
    if (readOnly(req)) {
      try {
        const state = await storage.read()
        const { hiddenModules, controls, startView, idleMinutes, clock, nightFrom, nightTo } = limitedAccess(req, state)
        limits = { hiddenModules, controls }
        if (!ordinaryUser(req)) panel = { startView, idleMinutes, clock, nightFrom, nightTo }
        project = projectRevision(state)
      } catch (error) {
        console.error('Storage unavailable:', error.code ?? error.name)
        sendJson(res, 503, { ok: false })
        return
      }
    }
    sendJson(res, 200, {
      serverMode: true,
      limits,
      panel,
      project,
      device: req.device,
      wallpanel: wallpanelInfo(req),
      canPair: supervised && access.trusted(req),
      canReset: !supervised || access.trusted(req),
      canDeploy: access.trusted(req) && Boolean(upstream),
      canEdit: !readOnly(req),
      tablet: supervised ? tablet.status() : undefined,
      haosManaged: Boolean(upstream),
      managedBy: upstream?.managedBy ?? 'browser_direct',
      ...RELEASE,
    })
    return
  }

  if (urlPath.startsWith('/api/archive/')) {
    if (!access.trusted(req)) return sendJson(res, 403, { ok: false })
    const params = new URLSearchParams(req.url.split('?')[1])
    try {
      if (req.method === 'GET' && urlPath === '/api/archive/status') {
        const snapshots = await recovery.list().catch(() => null)
        return sendJson(res, 200, { ...history.status(), snapshots: snapshots ?? [],
          snapshotError: snapshots === null || recovery.failed(), collector: energyCollector.status().collectorMode })
      }
      if (req.method === 'GET' && urlPath === '/api/archive/history') {
        const from = Number(params.get('from'))
        const until = Number(params.get('until'))
        const span = Number(params.get('span'))
        const maxDays = span === 10000 ? 1 : span === 60000 ? 7 : span === 0 ? 31 : 366
        if (!params.has('span') || ![0,10000,60000,3600000].includes(span) ||
            !Number.isSafeInteger(from) || !Number.isSafeInteger(until) || from <= 0 ||
            until <= from || until - from > maxDays * 86400000) return sendJson(res, 400, { ok: false })
        const bindings = span === 0 ? null : (await storage.read()).bindings
        return sendJson(res, 200, { rows: history.query(from, until, span, bindings) })
      }
      if (req.method === 'GET' && urlPath === '/api/archive/project') {
        return sendJson(res, 200, await recovery.read(params.get('name')))
      }
      if (req.method === 'POST' && urlPath === '/api/archive/project') {
        if (!req.headers['content-type']?.startsWith('application/json')) return sendJson(res, 415, { ok: false })
        const body = await readJsonBody(req).catch(() => null)
        if (body?.confirm !== true) return sendJson(res, 400, { ok: false })
        const name = await recovery.run(() => recovery.save('manual'))
        return sendJson(res, 200, { name })
      }
      if (req.method === 'POST' && urlPath === '/api/archive/restore') {
        if (!req.headers['content-type']?.startsWith('application/json')) return sendJson(res, 415, { ok: false })
        const body = await readJsonBody(req).catch(() => null)
        if (body?.confirm !== true || (!body?.name && !body?.envelope)) return sendJson(res, 400, { ok: false })
        const result = await recovery.run(() => recovery.restore({ name: body.name, envelope: body.envelope }))
        energyCollector.syncBindings(result.bindings)
        return sendJson(res, 200, {
          ok: true,
          safetySnapshot: result.safetySnapshot,
          restoredFields: result.restoredFields,
          restoredGraphs: result.restoredGraphs,
        })
      }
      return sendJson(res, 405, { ok: false })
    } catch (err) {
      const code = err?.statusCode === 400 || err?.statusCode === 404 ? err.statusCode : 503
      return sendJson(res, code, { ok: false })
    }
  }

  if (urlPath === '/api/storage/reset') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (supervised && !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req).catch(() => null)
    if (!body || body.confirm !== true) {
      sendJson(res, 400, { ok: false })
      return
    }
    try {
      await recovery.run(async () => {
        await vanaheim.verify()
        await energy.verify()
        await recovery.save('reset')
        await storage.reset()
        await vanaheim.reset()
        await energy.reset()
        await viewLocks.clear()
        energyCollector.syncBindings({})
        await revokeTablets()
        history.event('project_reset')
      })
      sendJson(res, 200, { ok: true })
    } catch (error) {
      history.event('storage_error')
      console.error('Storage reset unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/storage') {
    try {
      if (req.method === 'GET') {
        const state = await storage.read()
        if (state.updatedAt === null) state.powerLimit = NO_POWER_LIMIT
        // A page that loads again starts with every view locked.
        if (readOnly(req)) viewLocks.close(lockClient(req))
        sendJson(res, 200, readOnly(req) ? limitedProject(req, state) : state)
      } else if (req.method === 'PUT' || req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) {
          sendJson(res, 415, { ok: false })
          return
        }
        const body = await readJsonBody(req).catch(() => null)
        if (readOnly(req) && body && typeof body === 'object' &&
            Object.keys(body).some(key => key !== 'lang' && key !== 'revisions')) {
          sendJson(res, 403, { ok: false })
          return
        }
        const result = await recovery.run(() => storage.write(body))
        if (result === 409) history.event('conflict')
        if (typeof result === 'number') sendJson(res, result, { ok: false })
        else {
          if (body?.bindings) { energyCollector.syncBindings(body.bindings); history.event('bindings') }
          sendJson(res, 200, result)
        }
      } else {
        res.writeHead(405).end()
      }
    } catch (error) {
      history.event('storage_error')
      console.error('Storage unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/view-locks' && req.method === 'GET') {
    if (!access.trusted(req)) sendJson(res, 403, { ok: false })
    else if (!viewLocks.available()) sendJson(res, 503, { ok: false })
    else sendJson(res, 200, { views: viewLocks.list() })
    return
  }

  // Administrators set or remove a PIN. Everyone else opens a view with it, keeps it open
  // while it is in use, and closes it.
  if (['/api/view-locks', '/api/view-locks/open', '/api/view-locks/keep', '/api/view-locks/close'].includes(urlPath)) {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const setting = urlPath === '/api/view-locks'
    if (setting ? !access.trusted(req) : !readOnly(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    const body = await readJsonBody(req, MAX_PAIR_BODY_BYTES).catch(() => null)
    try {
      if (urlPath === '/api/view-locks/close') {
        viewLocks.close(lockClient(req))
        sendJson(res, 200, { ok: true })
      } else if (!validViewId(body?.id)) sendJson(res, 400, { ok: false })
      else if (setting) {
        if (body.pin !== null && !validPin(body.pin)) sendJson(res, 400, { ok: false })
        else {
          await viewLocks.set(body.id, body.pin)
          history.event('view_lock')
          sendJson(res, 200, { ok: true })
        }
      } else if (urlPath === '/api/view-locks/keep') {
        const kept = viewLocks.extend(lockClient(req), body.id)
        sendJson(res, kept ? 200 : 403, { ok: kept })
      } else if (!validPin(body.pin)) sendJson(res, 400, { ok: false })
      else {
        const state = await storage.read()
        if (!limitedProject(req, state).layout?.views.some(view => view.id === body.id)) {
          sendJson(res, 404, { ok: false })
          return
        }
        const result = await viewLocks.unlock(lockClient(req), body.id, body.pin)
        if (result.ok) {
          const view = limitedProject(req, state).layout.views.find(view => view.id === body.id)
          sendJson(res, 200, { cards: view.cards })
        } else sendJson(res, result.wait ? 429 : 403, result)
      }
    } catch (error) {
      history.event('storage_error')
      console.error('View locks unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/energy') {
    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }
    try {
      const state = await energy.read()
      sendJson(res, 200, { ...state, collector: energyCollector.status() })
    } catch (error) {
      history.event('storage_error')
      console.error('Energy storage unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/energy/sample') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (energyCollector.status().collectorMode === 'server_ha') {
      sendJson(res, 409, { ok: false, reason: 'server_managed_collector' })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req).catch(() => null)
    try {
      const stored = await storage.read()
      const configuredPower = typeof stored?.bindings?.totalPower === 'string' ? stored.bindings.totalPower.trim() : ''
      if (configuredPower && body?.entityId !== configuredPower) {
        sendJson(res, 409, { ok: false, reason: 'entity_mismatch' })
        return
      }
      const result = await energy.recordSample(body, { forcePersist: true })
      if (typeof result === 'number') sendJson(res, result, { ok: false })
      else sendJson(res, 200, { ...result.state, collector: energyCollector.status() })
    } catch (error) {
      history.event('storage_error')
      console.error('Energy sample failed:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath === '/api/energy/reset') {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    if (supervised && !access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      sendJson(res, 415, { ok: false })
      return
    }
    const body = await readJsonBody(req).catch(() => null)
    if (!body || body.confirm !== true) {
      sendJson(res, 400, { ok: false })
      return
    }
    try {
      await energy.reset()
      history.event('energy_reset')
      sendJson(res, 200, { ok: true })
    } catch (error) {
      history.event('storage_error')
      console.error('Energy reset unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath.startsWith('/api/vanaheim/') && readOnly(req)) {
    // System Health reads saved graphs too, so either module needs them.
    const allowed = await storage.read()
      .then(state => canSee(limitedAccess(req, state), 'vanaheim', 'heimdall'), () => false)
    if (!allowed) {
      sendJson(res, 403, { ok: false })
      return
    }
  }

  if (urlPath === '/api/vanaheim/graphs') {
    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }
    try {
      sendJson(res, 200, { graphs: await vanaheim.list() })
    } catch (error) {
      history.event('storage_error')
      console.error('Vanaheim storage unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath.startsWith('/api/vanaheim/deploy/')) {
    if (!access.trusted(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    const rawId = urlPath.slice('/api/vanaheim/deploy/'.length)
    let graphId
    try {
      graphId = decodeURIComponent(rawId)
    } catch {
      sendJson(res, 400, { ok: false })
      return
    }
    if (!isValidGraphId(graphId)) {
      sendJson(res, 400, { ok: false })
      return
    }
    if (req.method === 'GET') {
      const result = await vanaheimDeployer.getDeployed(graphId)
      sendJson(res, result.status, result)
      return
    }
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        sendJson(res, 415, { ok: false })
        return
      }
      const body = await readJsonBody(req).catch(() => null)
      if (!body || body.confirm !== true) {
        sendJson(res, 400, { ok: false, code: 'CONFIRM_REQUIRED' })
        return
      }
      // Best-effort snapshot of existing saved graph before updating HA Core
      await vanaheim.createSnapshot(graphId, 'pre_deploy').catch(() => {})
      const result = await vanaheimDeployer.deploy(graphId, body.config)
      if (result.ok) history.event('graph_deployed')
      sendJson(res, result.status, result)
      return
    }
    if (req.method === 'DELETE') {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        sendJson(res, 415, { ok: false })
        return
      }
      const body = await readJsonBody(req).catch(() => null)
      if (!body || body.confirm !== true) {
        sendJson(res, 400, { ok: false, code: 'CONFIRM_REQUIRED' })
        return
      }
      const result = await vanaheimDeployer.undeploy(graphId)
      if (result.ok) history.event('graph_undeployed')
      sendJson(res, result.status, result)
      return
    }
    res.writeHead(405).end()
    return
  }

  if (urlPath.startsWith('/api/vanaheim/graphs/')) {
    const restPath = urlPath.slice('/api/vanaheim/graphs/'.length)
    const parts = restPath.split('/')
    let graphId
    try {
      graphId = decodeURIComponent(parts[0] ?? '')
    } catch {
      sendJson(res, 400, { ok: false })
      return
    }
    if (!isValidGraphId(graphId)) {
      sendJson(res, 400, { ok: false })
      return
    }

    // Per-graph snapshots: /api/vanaheim/graphs/:id/snapshots[/:snapId]
    if (parts.length >= 2 && parts[1] === 'snapshots') {
      try {
        if (parts.length === 2) {
          if (req.method === 'GET') {
            const list = await vanaheim.listSnapshots(graphId)
            if (typeof list === 'number') sendJson(res, list, { ok: false })
            else sendJson(res, 200, { snapshots: list })
            return
          }
          if (req.method === 'POST') {
            if (readOnly(req)) {
              sendJson(res, 403, { ok: false })
              return
            }
            if (!req.headers['content-type']?.startsWith('application/json')) {
              sendJson(res, 415, { ok: false })
              return
            }
            const body = await readJsonBody(req).catch(() => null)
            const result = await vanaheim.createSnapshot(graphId, body?.reason ?? 'manual')
            if (typeof result === 'number') sendJson(res, result, { ok: false })
            else sendJson(res, 200, result)
            return
          }
          res.writeHead(405).end()
          return
        }
        if (parts.length === 3 && req.method === 'GET') {
          let snapId
          try {
            snapId = decodeURIComponent(parts[2])
          } catch {
            sendJson(res, 400, { ok: false })
            return
          }
          const result = await vanaheim.readSnapshot(graphId, snapId)
          if (typeof result === 'number') sendJson(res, result, { ok: false })
          else sendJson(res, 200, result)
          return
        }
        res.writeHead(405).end()
        return
      } catch (error) {
        history.event('storage_error')
        console.error('Vanaheim snapshot unavailable:', error.code ?? error.name)
        sendJson(res, 503, { ok: false })
        return
      }
    }

    if (parts.length !== 1) {
      sendJson(res, 404, { ok: false })
      return
    }
    if ((req.method === 'PUT' || req.method === 'DELETE') && readOnly(req)) {
      sendJson(res, 403, { ok: false })
      return
    }
    try {
      if (req.method === 'GET') {
        const result = await vanaheim.read(graphId)
        if (result === null) sendJson(res, 404, { ok: false })
        else if (typeof result === 'number') sendJson(res, result, { ok: false })
        else sendJson(res, 200, result)
      } else if (req.method === 'PUT') {
        if (!req.headers['content-type']?.startsWith('application/json')) {
          sendJson(res, 415, { ok: false })
          return
        }
        const body = await readJsonBody(req).catch(() => null)
        const result = await recovery.run(() => vanaheim.write(graphId, body))
        if (result === 409) history.event('conflict')
        if (result.ok) history.event('graph_saved')
        if (typeof result === 'number') sendJson(res, result, { ok: false })
        else sendJson(res, 200, result)
      } else if (req.method === 'DELETE') {
        if (!req.headers['content-type']?.startsWith('application/json')) {
          sendJson(res, 415, { ok: false })
          return
        }
        const body = await readJsonBody(req).catch(() => null)
        const result = await recovery.run(() => vanaheim.remove(graphId, body))
        if (result === 409) history.event('conflict')
        if (result.ok) history.event('graph_deleted')
        if (typeof result === 'number') sendJson(res, result, { ok: false })
        else sendJson(res, 200, result)
      } else {
        res.writeHead(405).end()
      }
    } catch (error) {
      history.event('storage_error')
      console.error('Vanaheim storage unavailable:', error.code ?? error.name)
      sendJson(res, 503, { ok: false })
    }
    return
  }

  if (urlPath.startsWith('/api/')) {
    res.writeHead(404).end()
    return
  }

  // 3. Statiske frontend-filer
  if (req.method === 'GET' || req.method === 'HEAD') {
    await serveStaticFile(urlPath, res)
    return
  }

  res.writeHead(404)
  res.end('Not found')
}

// WebSocket-bro for automatisk HAOS-tilkobling uten manuelt token i nettleser/nettbrett
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_CLIENT_PAYLOAD })

async function handleUpgrade(req, socket, head) {
  const urlPath = (req.url ?? '').split('?')[0]
  if (urlPath !== '/api/ha-ws') {
    socket.destroy()
    return
  }

  if (!access.authorized(req)) {
    socket.end(access.undecided(req)
      ? 'HTTP/1.1 503 Service Unavailable\r\n\r\n'
      : 'HTTP/1.1 401 Unauthorized\r\n\r\n')
    return
  }
  const ignoreError = () => {}
  socket.on('error', ignoreError)
  if (access.fromIngress(req)) await access.identify(req)
  socket.off('error', ignoreError)
  if (socket.destroyed) return
  const upstreamCfg = getUpstreamConfig()
  if (!upstreamCfg) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n')
    socket.destroy()
    return
  }

  // Home Assistant admins get the full bridge. Non-admin Ingress users and paired
  // tablets are limited by the command allowlist in wsPolicy.mjs.
  const limited = readOnly(req)

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamWs = new WebSocket(upstreamCfg.wsUrl)
    if (limited && !access.fromIngress(req)) {
      tabletSockets.set(clientWs, req.device?.id)
      clientWs.once('close', () => tabletSockets.delete(clientWs))
    }

    const closeBoth = () => {
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        clientWs.close()
      }
      if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
        upstreamWs.close()
      }
    }

    if (req.sessionExpires) {
      const expiry = setTimeout(() => clientWs.terminate(), req.sessionExpires - Date.now())
      clientWs.once('close', () => clearTimeout(expiry))
    }

    upstreamWs.on('message', (data) => {
      const text = data.toString()
      try {
        const msg = JSON.parse(text)
        // Håndter HA-autentisering automatisk på serversiden med SUPERVISOR_TOKEN
        if (msg.type === 'auth_required') {
          upstreamWs.send(JSON.stringify({ type: 'auth', access_token: upstreamCfg.token }))
          return
        }
      } catch {
        // videresend rå melding
      }
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(text)
      }
    })

    // Allowlist checks may read storage, so chain them to keep message order intact.
    let limitedQueue = Promise.resolve()
    // Read on every check so that changed settings apply to open connections at once.
    const loadPolicy = async () => {
      const state = await storage.read()
      const choice = limitedAccess(req, state)
      return {
        entities: projectEntities(limitedProject(req, state)),
        domains: controlDomains(choice),
        logbook: canSee(choice, 'activity'),
        traces: canSee(choice, 'activity', 'heimdall', 'vanaheim'),
      }
    }

    clientWs.on('message', (data, isBinary) => {
      const text = data.toString()
      if (limited) {
        limitedQueue = limitedQueue.then(async () => {
          const verdict = await checkLimitedMessage(text, isBinary, loadPolicy)
            .catch(() => ({ reject: null }))
          if (verdict.forward !== undefined) {
            if (upstreamWs.readyState === WebSocket.OPEN) upstreamWs.send(verdict.forward)
          } else if (verdict.reject && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify(verdict.reject))
          }
        })
        return
      }
      try {
        const msg = JSON.parse(text)
        // Ignorer eventuell auth-melding fra klienten siden serveren allerede autentiserer
        if (msg.type === 'auth') return
      } catch {
        // ignorer
      }
      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(text)
      }
    })

    upstreamWs.on('error', (err) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'auth_invalid', message: 'Home Assistant upstream unavailable' }))
        console.error('HA WebSocket upstream error:', err.code ?? err.name)
      }
      closeBoth()
    })

    upstreamWs.on('close', closeBoth)
    clientWs.on('close', closeBoth)
    clientWs.on('error', closeBoth)
  })
}

const host = SUPERVISOR_TOKEN ? '0.0.0.0' : '127.0.0.1'
export const tablet = createTablet({
  directory: process.env.SSL_DIR ?? '/ssl',
  dataDir: DATA_DIR,
  host,
  port: Number(process.env.TABLET_PORT ?? 8099),
  request: handleRequest,
  upgrade: handleUpgrade,
  lanAddress: createLanLookup(getUpstreamConfig),
})

async function refreshTablet() {
  const before = tablet.status().state
  await tablet.refresh()
  const after = tablet.status().state
  if (before !== after) history.event('tls_changed')
  if (before !== after) console.log('[Yggdrasil Home] Tablet TLS:', after)
  // An open connection counts as contact, and unsaved device changes get another try.
  for (const id of new Set(tabletSockets.values())) devices.touch(id)
  await devices.flush()
  await viewLocks.load()
  setTimeout(refreshTablet, 60000).unref()
}

export const server = http.createServer(handleRequest)
server.on('upgrade', handleUpgrade)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shutdown = () => {
    history.close()
    // Nobody looks after the plugs while the add-on is stopped, so leave them on.
    const plugs = Promise.race([charging.releaseAll(), new Promise(resolve => setTimeout(resolve, 3000))])
    void Promise.allSettled([energyCollector.stop(), plugs]).finally(() => process.exit(0))
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  history.event('startup')
  const daily = () => recovery.run(() => recovery.save('daily')).catch(() => {})
  void daily()
  setInterval(daily, 15 * 60000).unref()
  setInterval(history.maintain, 6 * 3600000).unref()
  setInterval(() => void charging.check(), 60_000).unref()
  server.listen(PORT, host, () => {
    const upstream = getUpstreamConfig()
    console.log(`[Yggdrasil Home] Listening on port ${server.address().port}`)
    if (supervised) void refreshTablet()
    if (upstream) void energyCollector.start()
    console.log(`[Yggdrasil Home] Statiske filer: ${PUBLIC_DIR}`)
    console.log(`[Yggdrasil Home] Synk-lagring:   ${STATE_FILE}`)
    console.log(`[Yggdrasil Home] HA-tilkobling:  ${upstream ? upstream.managedBy : 'direkte fra nettleser'}`)
  })
}
