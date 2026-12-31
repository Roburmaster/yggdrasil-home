import { randomBytes, randomInt } from 'node:crypto'

export function createAccess(supervised, isAdmin = async () => false, devices) {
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
    const key = sessionKey(req)
    const expires = sessions.get(key)
    if (expires > Date.now()) {
      req.sessionExpires = expires
      return true
    }
    req.device = devices?.find(key) ?? undefined
    return Boolean(req.device)
  }

  function sessionKey(req) {
    return req.headers.upgrade
      ? req.headers['sec-websocket-protocol']
      : req.headers['x-yggdrasil-session']
  }

  // A key that cannot be checked right now is not a wrong key. The device must keep it.
  function undecided(req) {
    return supervised && req.socket.encrypted && sameOrigin(req) && Boolean(sessionKey(req)) &&
      devices?.available() === false
  }

  function issue() {
    const code = randomInt(1_000_000_000, 10_000_000_000).toString()
    challenge = { code, expires: Date.now() + 300_000, attempts: 5 }
    return code
  }

  function useCode(code) {
    if (!challenge || challenge.expires <= Date.now() || challenge.attempts-- <= 0 ||
        challenge.code !== code) return false
    challenge = undefined
    return true
  }

  // Without a name: a session in memory, for up to 24 hours or until the server restarts.
  function redeem(code) {
    if (!useCode(code)) return null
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

  // With a name: a key that is stored (hashed) and works until it is revoked.
  async function redeemDevice(code, name) {
    return useCode(code) ? devices.add(name) : null
  }

  return { sessionKey, authorized, undecided, identify, fromIngress, trusted, sameOrigin, issue, redeem, redeemDevice, clearSessions }
}
