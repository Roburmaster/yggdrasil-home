import { execFile } from 'node:child_process'
import { X509Certificate, createPrivateKey, randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const day = 86400000

async function optional(path) {
  try {
    return await readFile(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}

function subject(host) {
  if (isIP(host) === 4) return 'IP:' + host
  if (host.length > 253 || !/[a-z]/i.test(host) ||
      !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) {
    throw Object.assign(new Error('Invalid tablet hostname'), { code: 'HOSTNAME' })
  }
  return 'DNS:' + host
}

async function issue(dir, host, days) {
  const extensions = host ? [
    'basicConstraints=critical,CA:FALSE',
    'keyUsage=critical,digitalSignature',
    'extendedKeyUsage=serverAuth',
    'subjectAltName=' + subject(host),
  ] : [
    'basicConstraints=critical,CA:TRUE,pathlen:0',
    'keyUsage=critical,keyCertSign,cRLSign',
    'subjectKeyIdentifier=hash',
  ]
  const args = [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-sha256', '-noenc', '-days', String(days), '-keyout', 'key.pem', '-out', 'cert.pem',
    '-subj', host ? '/CN=Yggdrasil Tablet' : '/CN=Yggdrasil Home ' + randomUUID().slice(0, 12),
    ...extensions.flatMap(value => ['-addext', value]),
  ]
  if (host) args.push('-CA', '../authority/cert.pem', '-CAkey', '../authority/key.pem')
  await run(process.env.OPENSSL || 'openssl', args, { cwd: dir, windowsHide: true, timeout: 15000 })
  await chmod(join(dir, 'key.pem'), 0o600)
}

async function authority(base) {
  const path = join(base, 'authority')
  const raw = await optional(join(path, 'cert.pem'))
  if (raw === null) {
    // Install the complete directory atomically. Never replace a partial or damaged CA.
    if (await optional(join(base, 'leaf.pem'))) throw new Error('Missing authority')
    const temp = await mkdtemp(join(base, 'init-'))
    try {
      await issue(temp, null, 3650)
      await rename(temp, path)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  const root = new X509Certificate(raw ?? await readFile(join(path, 'cert.pem')))
  const privateKey = createPrivateKey(await readFile(join(path, 'key.pem')))
  if (!root.ca || !root.verify(root.publicKey) || !root.checkPrivateKey(privateKey)) {
    throw new Error('Invalid authority')
  }
  if (Date.now() < Date.parse(root.validFrom) || Date.now() >= Date.parse(root.validTo)) {
    throw Object.assign(new Error('Authority outside validity period'), { code: 'ROOT_DATE' })
  }
  return root
}

function matches(leaf, root, host, pem) {
  return !leaf.ca && leaf.verify(root.publicKey) && leaf.checkPrivateKey(createPrivateKey(pem)) &&
    (isIP(host) ? leaf.checkIP(host) : leaf.checkHost(host, { subject: 'never' }))
}

async function localPair(base, host) {
  subject(host)
  await mkdir(base, { recursive: true, mode: 0o700 })
  const root = await authority(base)
  const file = join(base, 'leaf.pem')
  const old = await optional(file)
  const leaf = old && new X509Certificate(old)
  const remaining = leaf ? Date.parse(leaf.validTo) - Date.now() : 0
  const usable = leaf && matches(leaf, root, host, old) && remaining > 0 && Date.now() >= Date.parse(leaf.validFrom)
  const days = Math.min(90, Math.floor((Date.parse(root.validTo) - Date.now()) / day))
  if (usable && (remaining > 30 * day || days <= 30)) return { cert: old, key: old, root }
  if (days < 1) throw Object.assign(new Error('Authority expiring'), { code: 'ROOT_DATE' })

  const temp = await mkdtemp(join(base, 'renew-'))
  try {
    await issue(temp, host, days)
    const cert = await readFile(join(temp, 'cert.pem'))
    const key = await readFile(join(temp, 'key.pem'))
    if (!matches(new X509Certificate(cert), root, host, key)) throw new Error('Invalid new certificate')
    // Keep each leaf and key in one private file to survive an interrupted renewal.
    const bundle = join(temp, 'pair.pem')
    await writeFile(bundle, Buffer.concat([cert, key]), { mode: 0o600, flush: true })
    await rename(bundle, file)
    return { cert, key, root }
  } catch (error) {
    if (usable) return { cert: old, key: old, root, retry: true }
    throw error
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

export async function tabletCredentials(directory, dataDir, options) {
  const certfile = options.certfile?.trim() || 'fullchain.pem'
  const keyfile = options.keyfile?.trim() || 'privkey.pem'
  if (![certfile, keyfile].every(name => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name))) {
    throw new Error('Invalid filename')
  }
  const [cert, key] = await Promise.all([optional(join(directory, certfile)), optional(join(directory, keyfile))])
  const external = join(dataDir, 'tablet-external')
  if (cert && key) {
    // Remember external management across restarts and temporary /ssl unavailability.
    if (!await optional(external)) await writeFile(external, 'external', { mode: 0o600 })
    return { cert, key }
  }
  if (cert || key || options.auto_certificate === false || certfile !== 'fullchain.pem' ||
      keyfile !== 'privkey.pem' || await optional(external)) {
    throw Object.assign(new Error('External credentials missing'), { code: 'ENOENT' })
  }
  try {
    return await localPair(join(dataDir, 'tablet-tls'), options.tablet_host?.trim() || 'homeassistant.local')
  } catch (error) {
    // A lost CA key or a missing OpenSSL binary is not an absent external certificate.
    if (error.code === 'ENOENT') throw new Error('Local certificate setup incomplete')
    throw error
  }
}
