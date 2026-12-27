import { DEFAULT_HOST, tabletCredentials } from './certificates.mjs'
import https from 'node:https'
import { X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'

function certificateHost(cert, configured) {
  const names = (cert.subjectAltName ?? '').split(', ')
  const host = configured?.trim() || names.find(name =>
    /^(DNS:|IP Address:)[a-zA-Z0-9.-]+$/.test(name)
  )?.split(':')[1]
  if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) return null
  if (isIP(host) === 4) return cert.checkIP(host) ? host : null
  if (!/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*$/.test(host)) return null
  const url = new URL('https://' + host)
  if (url.hostname !== host.toLowerCase()) return null
  return cert.checkHost(host, { subject: 'never', partialWildcards: false }) ? host : null
}

// HTTP Ingress runs on a separate, unpublished listener. Never downgrade
// the tablet listener to HTTP, including during certificate renewal.
export function createTablet({ directory, dataDir, host, port, request, upgrade, lanAddress = async () => null }) {
  let server
  let status = { state: 'disabled' }
  let publicRoot
  let previous
  const sockets = new Set()

  function stop(state, expiresAt) {
    status = { state, expiresAt }
    publicRoot = undefined
    previous = undefined
    server?.close()
    server = undefined
    for (const socket of sockets) socket.destroy()
  }

  async function refresh() {
    try {
      const options = JSON.parse(await readFile(join(dataDir, 'options.json'), 'utf8'))
      if (options.ssl === false) return stop('disabled')
      const { cert, key, root, retry } = await tabletCredentials(directory, dataDir, options, lanAddress)
      const leaf = new X509Certificate(cert)
      const expiresAt = Date.parse(leaf.validTo)
      if (Date.now() >= expiresAt) return stop('expired', expiresAt)
      if (Date.now() < Date.parse(leaf.validFrom)) return stop('future')
      const hostname = certificateHost(leaf, options.tablet_host)
      if (!hostname) return stop('hostname')
      const credentials = { cert, key, minVersion: 'TLSv1.2' }
      if (!server) {
        server = https.createServer(credentials, request)
        server.on('upgrade', upgrade)
        server.on('connection', socket => {
          sockets.add(socket)
          socket.once('close', () => sockets.delete(socket))
        })
        server.listen(port, host)
        await once(server, 'listening')
      } else if (!previous.cert.equals(cert) || !previous.key.equals(key)) {
        server.setSecureContext(credentials)
      }
      previous = credentials
      const local = root && {
        fingerprint: root.fingerprint256,
        expiresAt: Date.parse(root.validTo),
        retry: Boolean(retry),
        // The name keeps working next to the IP address, for devices already paired with it.
        alternative: hostname !== DEFAULT_HOST && leaf.checkHost(DEFAULT_HOST) ? DEFAULT_HOST : undefined,
      }
      if (root && local.fingerprint !== status.local?.fingerprint) {
        console.log('[Yggdrasil Home] Local CA SHA-256:', local.fingerprint)
      }
      publicRoot = root?.raw
      status = { state: 'ready', hostname, expiresAt, port: server.address().port, local }
    } catch (error) {
      const states = { ENOENT: 'missing', EADDRINUSE: 'busy', HOSTNAME: 'hostname', ROOT_DATE: 'rootDate' }
      stop(states[error.code] ?? 'invalid')
    }
  }

  return { refresh, publicRoot: () => publicRoot, status: () => status, close: () => stop('disabled') }
}
