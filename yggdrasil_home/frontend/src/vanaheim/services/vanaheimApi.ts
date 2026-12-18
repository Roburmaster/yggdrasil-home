import { sessionProtocol } from '../../services/serverSync'
import type { VanaheimGraph, VanaheimGraphSummary } from '../types/graph'

export type VanaheimApiErrorCode = 'unauthorized' | 'forbidden' | 'conflict' | 'precondition' | 'not_found' | 'invalid' | 'unavailable'

export class VanaheimApiError extends Error {
  readonly code: VanaheimApiErrorCode
  readonly status: number
  readonly detail?: string

  constructor(code: VanaheimApiErrorCode, status: number, message?: string, detail?: string) {
    super(message ?? code)
    this.code = code
    this.status = status
    this.detail = detail
  }
}

function statusToCode(status: number): VanaheimApiErrorCode {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 409) return 'conflict'
  if (status === 428) return 'precondition'
  if (status === 404) return 'not_found'
  if (status === 400 || status === 413 || status === 415 || status === 422) return 'invalid'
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
    let detail: string | undefined
    try {
      const parsed = (await response.json()) as { detail?: string; error?: string; code?: string }
      detail = parsed.detail || parsed.error || parsed.code
    } catch {
      // ignore
    }
    throw new VanaheimApiError(statusToCode(response.status), response.status, detail ?? statusToCode(response.status), detail)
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

export interface DeployedAutomationInfo {
  ok: true
  deployed: boolean
  automationId: string
  config: Record<string, unknown> | null
}

export async function getDeployedAutomation(id: string): Promise<DeployedAutomationInfo> {
  const res = await vanaheimFetch(`deploy/${encodeURIComponent(id)}`, { method: 'GET' })
  return res.json()
}

export async function deployAutomationToHa(
  id: string,
  config: Record<string, unknown>
): Promise<{ ok: true; automationId: string }> {
  const res = await vanaheimFetch(`deploy/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify({ confirm: true, config }),
  })
  return res.json()
}

export async function undeployAutomationFromHa(
  id: string
): Promise<{ ok: true; automationId: string; existed: boolean }> {
  const res = await vanaheimFetch(`deploy/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirm: true }),
  })
  return res.json()
}

export interface VanaheimSnapshotMeta {
  id: string
  createdAt: string
  reason: string
  nodeCount: number
  edgeCount: number
}

export async function listGraphSnapshots(id: string): Promise<VanaheimSnapshotMeta[]> {
  const res = await vanaheimFetch(`graphs/${encodeURIComponent(id)}/snapshots`, { method: 'GET' })
  const data = (await res.json()) as { snapshots?: VanaheimSnapshotMeta[] }
  return Array.isArray(data.snapshots) ? data.snapshots : []
}

export async function createGraphSnapshot(
  id: string,
  reason = 'manual'
): Promise<{ ok: true; id: string; createdAt: string; reason: string }> {
  const res = await vanaheimFetch(`graphs/${encodeURIComponent(id)}/snapshots`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
  return res.json()
}

export async function readGraphSnapshot(
  id: string,
  snapId: string
): Promise<{ id: string; createdAt: string; reason: string; graph: VanaheimGraph }> {
  const res = await vanaheimFetch(
    `graphs/${encodeURIComponent(id)}/snapshots/${encodeURIComponent(snapId)}`,
    { method: 'GET' }
  )
  return res.json()
}
