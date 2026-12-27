import { WebSocket } from 'ws'

const FRESH_MS = 30_000
const STALE_MS = 5 * 60_000
const TIMEOUT_MS = 5_000

function fetchUsers({ wsUrl, token }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    const finish = (error, users) => {
      clearTimeout(timer)
      ws.terminate()
      if (error) reject(error)
      else resolve(users)
    }
    const timer = setTimeout(() => finish(new Error('User lookup timed out')), TIMEOUT_MS)
    ws.on('error', finish)
    ws.on('close', () => finish(new Error('User lookup connection closed')))
    ws.on('message', data => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return finish(new Error('Invalid user lookup response'))
      }
      if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }))
      else if (msg.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type: 'config/auth/list' }))
      else if (msg.type === 'auth_invalid') finish(new Error('User lookup not authorized'))
      else if (msg.id === 1) {
        if (msg.success && Array.isArray(msg.result)) finish(null, msg.result)
        else finish(new Error('User lookup rejected'))
      }
    })
  })
}

// Resolves whether an Ingress user is a Home Assistant admin. Only the user ID set by
// the Supervisor is used: group headers are missing, and not filtered, on older versions.
// Fails closed: unknown users and failed lookups never count as admin.
export function createAdminLookup(getUpstreamConfig) {
  let admins = new Set()
  let loadedAt = -Infinity
  let pending

  async function load() {
    const upstream = getUpstreamConfig()
    if (!upstream) throw new Error('Home Assistant is not configured')
    const users = await fetchUsers(upstream)
    admins = new Set(users
      .filter(user => user.is_active && (user.is_owner || user.group_ids?.includes('system-admin')))
      .map(user => user.id))
    loadedAt = performance.now()
  }

  return async function isAdmin(userId) {
    if (typeof userId !== 'string' || !userId) return false
    if (performance.now() - loadedAt > FRESH_MS) {
      try {
        await (pending ??= load().finally(() => { pending = undefined }))
      } catch (error) {
        console.error('[Yggdrasil Home] Admin lookup failed:', error.code ?? error.message)
        // A short Core restart must not lock admins out of a page that is already in use.
        if (performance.now() - loadedAt > STALE_MS) return false
      }
    }
    return admins.has(userId)
  }
}
