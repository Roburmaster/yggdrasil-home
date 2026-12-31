import { mayControl, type UserAccess, type UserLimits } from '../utils/userAccess'

export type TabletStatus =
  | {
      state: 'ready'
      hostname: string
      expiresAt: number
      port: number
      local?: { fingerprint: string; expiresAt: number; retry: boolean; alternative?: string }
    }
  | { state: 'rootDate' | 'disabled' | 'expired' | 'future' | 'missing' | 'hostname' | 'invalid' | 'busy' }

export function tabletUrl(tablet?: TabletStatus, hostname?: string) {
  return tablet?.state === 'ready' ? 'https://' + (hostname ?? tablet.hostname) + ':' + tablet.port + '/' : ''
}

export function renewalDue(tablet?: TabletStatus) {
  return tablet?.state === 'expired' ||
    (tablet?.state === 'ready' && tablet.expiresAt - Date.now() <= 30 * 86400000)
}

export async function refreshInfo(): Promise<ServerInfo> {
  const response = await request('info')
  if (!response.ok) throw new Error()
  return response.json()
}

export interface ServerInfo {
  serverMode: boolean
  haosManaged: boolean
  managedBy: 'haos_supervisor' | 'server_env' | 'browser_direct'
  version: string
  canPair?: boolean
  canReset?: boolean
  canDeploy?: boolean
  /** false on paired tablets and for non-admin Home Assistant users: the shared project is read-only there (except language). */
  canEdit?: boolean
  /** Only set for Home Assistant users who are not administrators. */
  limits?: UserLimits
  tablet?: TabletStatus
  /** Only set on a named, paired device. `rotate` asks it to replace its key. */
  device?: { id: string; name: string; rotate: boolean }
}

export interface PairedDevice {
  id: string
  name: string
  createdAt: number
  seenAt: number
  connected: boolean
}

interface SharedServerState {
  floorplan?: unknown
  layout?: unknown
  bindings?: unknown
  lang?: 'nb' | 'en'
  /** Ratatosk inbox: when new devices were last acknowledged. */
  ratatosk?: unknown
  userAccess?: UserAccess
}

type Key = keyof SharedServerState
type Revisions = Partial<Record<Key, string>>
type Problem = 'pair' | 'conflict' | 'unavailable'
const sessionKey = 'yggdrasil_tablet_session'
export const shared: SharedServerState = {}
let revisions: Revisions = {}
let info: ServerInfo
let startup: Promise<Problem | null> | undefined

// Named devices keep their key in localStorage, so it survives a restart of the browser. The copy
// in sessionStorage is for unnamed 24-hour sessions, and for wall panel apps that supply or save it.
function keptKey() {
  try {
    return localStorage.getItem(sessionKey) || undefined
  } catch {
    return undefined
  }
}

function keepKey(key: string) {
  sessionStorage.setItem(sessionKey, key)
  try {
    localStorage.setItem(sessionKey, key)
  } catch {
    // The key then lasts as long as this tab.
  }
}

function dropKeptKey() {
  try {
    localStorage.removeItem(sessionKey)
  } catch {
    // ignore storage errors
  }
}

export function sessionProtocol() {
  return keptKey() ?? (sessionStorage.getItem(sessionKey) || undefined)
}

function request(path: string, body?: unknown, session = sessionProtocol()) {
  return fetch('./api/' + path, {
    method: path === 'storage' && body ? 'PUT' : body ? 'POST' : 'GET',
    headers: {
      ...(session && { 'X-Yggdrasil-Session': session }),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
}

/** With a name the device stays paired until it is revoked. Without one: this tab, up to 24 hours. */
export async function pair(code: string, name?: string) {
  const res = await request('pair', name ? { code, name } : { code })
  if (!res.ok) throw new Error(String(res.status))
  const { session, device } = await res.json()
  if (device) keepKey(session)
  else {
    dropKeptKey()
    sessionStorage.setItem(sessionKey, session)
  }
  location.reload()
}

// The server accepts the current key until the new one has been used, and for a day after that,
// so an interrupted change never locks the device out. Only a key that works is kept.
async function rotateKey() {
  try {
    const res = await request('tablet-key/rotate', {})
    if (!res.ok) return
    const { session } = await res.json()
    if ((await request('info', undefined, session)).ok) keepKey(session)
  } catch {
    // Tried again at the next start.
  }
}

export async function pairedDevices(): Promise<PairedDevice[]> {
  const res = await request('tablet-devices')
  if (!res.ok) throw new Error(String(res.status))
  return (await res.json()).devices
}

export async function revokeDevice(id: string) {
  const res = await request('tablet-devices/revoke', { id, confirm: true })
  // 404: someone else already removed it.
  if (!res.ok && res.status !== 404) throw new Error(String(res.status))
}

export async function checkTabletSession() {
  if (!sessionProtocol()) return
  try {
    const res = await request('info')
    if (res.status === 401) window.dispatchEvent(new CustomEvent('sync-error', { detail: 'pair' }))
  } catch {
    // Network outages use normal WebSocket reconnect handling.
  }
}

export async function revokeTabletSessions() {
  const res = await request('tablet-sessions/revoke', { confirm: true })
  if (!res.ok) throw new Error(String(res.status))
}

export async function issueCode(): Promise<string> {
  const res = await request('pair-code', {})
  if (!res.ok) throw new Error()
  return (await res.json()).code
}

async function initialize(): Promise<Problem | null> {
  try {
    let response = await request('info')
    const supplied = sessionStorage.getItem(sessionKey)
    if (response.status === 401 && supplied && keptKey() && supplied !== keptKey()) {
      // A wall panel app has paired again and supplied a newer key than the one kept here.
      dropKeptKey()
      response = await request('info')
    }
    if (response.status === 401) return 'pair'
    if (!response.ok) return 'unavailable'
    info = await response.json()
    if (!info.serverMode) return 'unavailable'
    const key = sessionProtocol()
    if (info.device && key) {
      keepKey(key)
      if (info.device.rotate) await rotateKey()
    }
    const res = await request('storage')
    if (res.status === 401) return 'pair'
    if (!res.ok) return 'unavailable'
    const { revisions: current, updatedAt, ...data } = await res.json()
    if (!current) return 'unavailable'
    revisions = current
    Object.assign(shared, data)
    return null
  } catch {
    return 'unavailable'
  }
}

export function startSync() {
  return startup ??= initialize()
}

export function serverInfo() {
  return info
}

export function canControl(entityId: string | undefined) {
  return mayControl(info?.limits, entityId)
}

export async function saveUserAccess(userAccess: UserAccess) {
  const res = await request('storage', {
    userAccess,
    revisions: { userAccess: revisions.userAccess ?? null },
  })
  if (!res.ok) throw new Error(String(res.status))
  revisions.userAccess = (await res.json()).revisions.userAccess
  shared.userAccess = userAccess
}

let queue = Promise.resolve()
const blocked = new Set<Key>()
const pending = new Map<Key, ReturnType<typeof setTimeout>>()
let inFlight = 0
let resetting = false

const LOCAL_STORAGE_KEYS = [
  'yggdrasil_layout_v1',
  'yggdrasil_floorplan_v2',
  'yggdrasil_ha_config_v1',
  'yggdrasil_entity_bindings_v1',
  'strom_dashboard_lang_v1',
] as const

window.addEventListener('beforeunload', event => {
  if (!resetting && (pending.size || inFlight || blocked.size)) {
    event.preventDefault()
    event.returnValue = true
  }
})

export async function resetToFreshInstall() {
  for (const timer of pending.values()) clearTimeout(timer)
  pending.clear()
  await queue
  const res = await request('storage/reset', { confirm: true })
  if (!res.ok) throw new Error(String(res.status))
  resetting = true
  blocked.clear()
  revisions = {}
  for (const key of Object.keys(shared) as Key[]) delete shared[key]
  try {
    for (const key of LOCAL_STORAGE_KEYS) localStorage.removeItem(key)
    sessionStorage.removeItem(sessionKey)
    dropKeptKey()
  } catch {
    // ignore storage errors
  }
  location.reload()
}

// Update the in-memory snapshot immediately so remounting a view cannot
// restore an older server copy while a debounced edit is still pending.
export function saveShared(key: Key, value: unknown, delay = 0) {
  Object.assign(shared, { [key]: value })
  // Limited clients cannot change the shared project; keep the edit local to this tab.
  if (info?.canEdit === false && key !== 'lang') return
  clearTimeout(pending.get(key))
  pending.set(key, setTimeout(() => {
    pending.delete(key)
    inFlight++
    queue = queue.then(async () => {
      if (blocked.has(key)) return
      let problem: Problem = 'unavailable'
      try {
        const res = await request('storage', {
          [key]: value,
          revisions: { [key]: revisions[key] ?? null },
        })
        if (res.ok) {
          revisions[key] = (await res.json()).revisions[key]
          return
        }
        if (res.status === 409) problem = 'conflict'
        if (res.status === 401) problem = 'pair'
      } catch {
        // An uncertain write must never be retried against a newer revision.
      }
      blocked.add(key)
      window.dispatchEvent(new CustomEvent('sync-error', { detail: problem }))
    }).finally(() => { inFlight-- })
  }, delay))
}

export function getRelativeHaBridgeWsUrl(): string {
  const url = new URL('./api/ha-ws', window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}
