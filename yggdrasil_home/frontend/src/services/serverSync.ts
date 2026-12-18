export interface ServerInfo {
  serverMode: boolean
  haosManaged: boolean
  managedBy: 'haos_supervisor' | 'server_env' | 'browser_direct'
  version: string
}

export interface SharedServerState {
  floorplan?: unknown
  layout?: unknown
  bindings?: unknown
  lang?: 'nb' | 'en'
  updatedAt?: string | null
}

let cachedInfoPromise: Promise<ServerInfo> | null = null

export function fetchServerInfo(): Promise<ServerInfo> {
  if (!cachedInfoPromise) {
    cachedInfoPromise = fetch('./api/info', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('No server')
        return (await res.json()) as ServerInfo
      })
      .catch(() => ({
        serverMode: false,
        haosManaged: false,
        managedBy: 'browser_direct' as const,
        version: '',
      }))
  }
  return cachedInfoPromise
}

export async function fetchSharedState(): Promise<SharedServerState | null> {
  try {
    const info = await fetchServerInfo()
    if (!info.serverMode) return null
    const res = await fetch('./api/storage', { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as SharedServerState
  } catch {
    return null
  }
}

export async function pushSharedState(patch: Partial<SharedServerState>): Promise<boolean> {
  try {
    const info = await fetchServerInfo()
    if (!info.serverMode) return false
    const res = await fetch('./api/storage', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * Bygger riktig WebSocket-adresse til Add-on-broen (/api/ha-ws),
 * også når appen kjører bak HAOS Ingress (/api/hassio_ingress/<token>/).
 */
export function getRelativeHaBridgeWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const basePath = window.location.pathname.endsWith('/')
    ? window.location.pathname
    : window.location.pathname.replace(/\/[^/]*$/, '/')
  return `${proto}//${window.location.host}${basePath}api/ha-ws`
}
