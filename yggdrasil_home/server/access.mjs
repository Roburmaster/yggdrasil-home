import { randomBytes, randomInt } from 'node:crypto'

export function createAccess(supervised, isAdmin = async () => false) {
  let challenge
  const sessions = new Map()
  const adminRequests = new WeakSet()

  // Only the Supervisor's socket counts as Ingress. Never use forwarded headers for this.
  function fromIngress(req) {
    return supervised && !req.socket.encrypted && req.socket.remoteAddress === '172.30.32.2'
  }

  // Must run before trusted(): Ingress is open to every Home Assistant user, so the
  // Supervisor-provided user ID decides who is an admin.
  async function identify(req) {
    if (fromIngress(req) && await isAdmin(req.headers['x-remote-user-id'])) adminRequests.add(req)
  }

  // Full access: Home Assistant admins through Ingress, or loopback in development.
  function trusted(req) {
    if (supervised) return fromIngress(req) && adminRequests.has(req)
    return req.socket.remoteAddress === '127.0.0.1' &&
      /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')
  }

  function sameOrigin(req) {
    if (!req.headers.origin) return true
    return req.headers.origin === (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host
  }

  function authorized(req) {
    if (fromIngress(req)) return true
    if (supervised && !req.socket.encrypted) return false
    if (!sameOrigin(req)) return false
    if (!supervised) return trusted(req)
    const key = req.headers.upgrade
      ? req.headers['sec-websocket-protocol']
      : req.headers['x-yggdrasil-session']
    const expires = sessions.get(key)
    if (!expires || expires <= Date.now()) return false
    req.sessionExpires = expires
    return true
  }

  function issue() {
    const code = randomInt(1_000_000_000, 10_000_000_000).toString()
    challenge = { code, expires: Date.now() + 300_000, attempts: 5 }
    return code
  }

  function redeem(code) {
    if (!challenge || challenge.expires <= Date.now() || challenge.attempts-- <= 0 ||
        challenge.code !== code) return null
    challenge = undefined
    for (const [key, expires] of sessions) {
      if (expires <= Date.now()) sessions.delete(key)
    }
    const key = randomBytes(32).toString('hex')
    sessions.set(key, Date.now() + 24 * 3600_000)
    return key
  }

  function clearSessions() {
    challenge = undefined
    sessions.clear()
  }

  return { authorized, identify, fromIngress, trusted, sameOrigin, issue, redeem, clearSessions }
}
