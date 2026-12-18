import { sessionProtocol } from '../../services/serverSync'
import type { VanaheimGraph, VanaheimGraphSummary } from '../types/graph'

export type VanaheimApiErrorCode = 'unauthorized' | 'conflict' | 'precondition' | 'not_found' | 'invalid' | 'unavailable'

export class VanaheimApiError extends Error {
  readonly code: VanaheimApiErrorCode
  readonly status: number

  constructor(code: VanaheimApiErrorCode, status: number, message?: string) {
    super(message ?? code)
    this.code = code
    this.status = status
  }
}

function statusToCode(status: number): VanaheimApiErrorCode {
  if (status === 401) return 'unauthorized'
  if (status === 409) return 'conflict'
  if (status === 428) return 'precondition'
  if (status === 404) return 'not_found'
  if (status === 400 || status === 413 || status === 415) return 'invalid'
  return 'unavailable'
}

async function vanaheimFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const session = sessionProtocol()
  const headers: Record<string, string> = {
    ...(session ? { 'X-Yggdrasil-Session': session } : {}),
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
  }
  let response: Response
  try {
    response = await fetch(`./api/vanaheim/${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new VanaheimApiError('unavailable', 0, 'Network error')
  }
  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('sync-error', { detail: 'pair' }))
  }
  if (!response.ok) {
    throw new VanaheimApiError(statusToCode(response.status), response.status)
  }
  return response
}

export async function listVanaheimGraphs(): Promise<VanaheimGraphSummary[]> {
  const res = await vanaheimFetch('graphs', { method: 'GET' })
  const data = (await res.json()) as { graphs?: VanaheimGraphSummary[] }
  return Array.isArray(data.graphs) ? data.graphs : []
}

export async function loadVanaheimGraph(
  id: string
): Promise<{ id: string; revision: string; updatedAt: string; graph: VanaheimGraph }> {
  const res = await vanaheimFetch(`graphs/${encodeURIComponent(id)}`, { method: 'GET' })
  return res.json()
}

export async function saveVanaheimGraph(
  graph: VanaheimGraph,
  revision: string | null
): Promise<{ ok: true; id: string; revision: string; updatedAt: string }> {
  const res = await vanaheimFetch(`graphs/${encodeURIComponent(graph.id)}`, {
    method: 'PUT',
    body: JSON.stringify({ graph, revision }),
  })
  return res.json()
}

export async function deleteVanaheimGraph(
  id: string,
  revision: string
): Promise<{ ok: true; id: string }> {
  const res = await vanaheimFetch(`graphs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: JSON.stringify({ revision }),
  })
  return res.json()
}
