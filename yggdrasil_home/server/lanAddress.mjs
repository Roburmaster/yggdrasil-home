import { isIPv4 } from 'node:net'
import { haRequest } from './haRequest.mjs'

const REFRESH_MS = 5 * 60_000
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
const VIRTUAL = /^(lo|docker|hassio|veth|br-|tun|tap|wg|tailscale|zt)/

// Picks the private IPv4 address of the adapter Home Assistant itself uses on the network.
export function pickLanAddress(adapters) {
  if (!Array.isArray(adapters)) return null
  const usable = adapters.filter(adapter => adapter?.enabled && !VIRTUAL.test(adapter.name ?? ''))
  const ordered = [...usable.filter(adapter => adapter.default), ...usable.filter(adapter => !adapter.default)]
  for (const adapter of ordered) {
    const match = adapter.ipv4?.find(entry => isIPv4(entry?.address) && PRIVATE.test(entry.address))
    if (match) return match.address
  }
  return null
}

// Resolves to the LAN address, or null while it is unknown. Keeps the last known
// address through Home Assistant restarts.
export function createLanLookup(getUpstreamConfig) {
  let address = null
  let loadedAt = -Infinity
  return async function lanAddress() {
    const upstream = getUpstreamConfig()
    if (!upstream || performance.now() - loadedAt < REFRESH_MS) return address
    try {
      const found = pickLanAddress((await haRequest(upstream, 'network'))?.adapters)
      if (found) {
        address = found
        loadedAt = performance.now()
      }
    } catch {
      // Home Assistant may be restarting. The next refresh tries again.
    }
    return address
  }
}
