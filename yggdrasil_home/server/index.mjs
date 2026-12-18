import http from 'node:http'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number.parseInt(process.env.PORT ?? '8099', 10)
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(__dirname, '..', 'data')
const STATE_FILE = path.join(DATA_DIR, 'yggdrasil-state.json')
const MAX_BODY_BYTES = 16 * 1024 * 1024 // 16 MB (støtter opplastede plantegningsbilder)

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
    return {
      wsUrl,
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

async function readSharedState() {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return { updatedAt: null }
  }
}

async function writeSharedState(patch) {
  await fs.mkdir(DATA_DIR, { recursive: true })
  const existing = await readSharedState()
  const merged = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  }
  const tmpPath = `${STATE_FILE}.tmp`
  await fs.writeFile(tmpPath, JSON.stringify(merged), 'utf-8')
  await fs.rename(tmpPath, STATE_FILE)
  return merged
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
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
  const cleanPath = decodeURIComponent(reqPath.split('?')[0])
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '')
  const resolved = path.resolve(PUBLIC_DIR, rel)

  // Hindre path traversal utenfor PUBLIC_DIR
  if (!resolved.startsWith(PUBLIC_DIR)) {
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

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0]

  // 1. Server- og HAOS-status
  if (urlPath === '/api/info' && req.method === 'GET') {
    const upstream = getUpstreamConfig()
    sendJson(res, 200, {
      serverMode: true,
      haosManaged: Boolean(upstream),
      managedBy: upstream?.managedBy ?? 'browser_direct',
      version: '0.1.0-alpha.5',
    })
    return
  }

  // 2. Sentral synkronisering av 3D-hus, rom, etasjer, egne visninger og språk
  if (urlPath === '/api/storage' && req.method === 'GET') {
    const state = await readSharedState()
    sendJson(res, 200, state)
    return
  }

  if (urlPath === '/api/storage' && (req.method === 'PUT' || req.method === 'POST')) {
    try {
      const body = await readJsonBody(req)
      const allowed = {}
      if ('floorplan' in body) allowed.floorplan = body.floorplan
      if ('layout' in body) allowed.layout = body.layout
      if ('bindings' in body) allowed.bindings = body.bindings
      if ('lang' in body) allowed.lang = body.lang
      const saved = await writeSharedState(allowed)
      sendJson(res, 200, { ok: true, updatedAt: saved.updatedAt })
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Bad request' })
    }
    return
  }

  // 3. Statiske frontend-filer
  if (req.method === 'GET' || req.method === 'HEAD') {
    await serveStaticFile(urlPath, res)
    return
  }

  res.writeHead(404)
  res.end('Not found')
})

// WebSocket-bro for automatisk HAOS-tilkobling uten manuelt token i nettleser/nettbrett
const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  const urlPath = (req.url ?? '').split('?')[0]
  if (urlPath !== '/api/ha-ws') {
    socket.destroy()
    return
  }

  const upstreamCfg = getUpstreamConfig()
  if (!upstreamCfg) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n')
    socket.destroy()
    return
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamWs = new WebSocket(upstreamCfg.wsUrl)

    const closeBoth = () => {
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        clientWs.close()
      }
      if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
        upstreamWs.close()
      }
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

    clientWs.on('message', (data) => {
      const text = data.toString()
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
        clientWs.send(JSON.stringify({ type: 'auth_invalid', message: `HAOS upstream-feil: ${err.message}` }))
      }
      closeBoth()
    })

    upstreamWs.on('close', closeBoth)
    clientWs.on('close', closeBoth)
    clientWs.on('error', closeBoth)
  })
})

server.listen(PORT, '0.0.0.0', () => {
  const upstream = getUpstreamConfig()
  console.log(`[Yggdrasil Home] Lytter på http://0.0.0.0:${PORT}`)
  console.log(`[Yggdrasil Home] Statiske filer: ${PUBLIC_DIR}`)
  console.log(`[Yggdrasil Home] Synk-lagring:   ${STATE_FILE}`)
  console.log(`[Yggdrasil Home] HA-tilkobling:  ${upstream ? upstream.managedBy : 'direkte fra nettleser'}`)
})
