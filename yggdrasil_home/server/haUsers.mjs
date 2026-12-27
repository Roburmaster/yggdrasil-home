import { haRequest } from './haRequest.mjs'

const FRESH_MS = 30_000
const STALE_MS = 5 * 60_000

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
    const users = await haRequest(upstream, 'config/auth/list')
    if (!Array.isArray(users)) throw new Error('Invalid user lookup response')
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
