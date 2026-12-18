import { randomBytes, randomInt } from 'node:crypto'

export function createAccess(supervised) {
  let challenge
  const sessions = new Map()

  function trusted(req) {
    // Only the Supervisor's socket is trusted. Never use forwarded headers.
    if (supervised) return !req.socket.encrypted && req.socket.remoteAddress === '172.30.32.2'
    return req.socket.remoteAddress === '127.0.0.1' &&
      /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')
  }

  function sameOrigin(req) {
    if (!req.headers.origin) return true
    return req.headers.origin === (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host
  }

  function authorized(req) {
    if (supervised && trusted(req)) return true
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

  return { authorized, trusted, sameOrigin, issue, redeem, clearSessions }
}
