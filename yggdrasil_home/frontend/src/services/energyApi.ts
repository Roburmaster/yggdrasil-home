import { sessionProtocol } from './serverSync'
import type { EnergyEngineSnapshot } from '../types/ha'

function energyHeaders(hasBody = false): Record<string, string> {
  const session = sessionProtocol()
  return {
    ...(session ? { 'X-Yggdrasil-Session': session } : {}),
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  }
}

export async function fetchEnergySnapshot(): Promise<EnergyEngineSnapshot | null> {
  try {
    const res = await fetch('./api/energy', {
      method: 'GET',
      headers: energyHeaders(false),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    return (await res.json()) as EnergyEngineSnapshot
  } catch {
    return null
  }
}

export async function pushEnergySample(
  entityId: string,
  powerW: number,
  timestampMs?: number
): Promise<EnergyEngineSnapshot | null> {
  try {
    const res = await fetch('./api/energy/sample', {
      method: 'POST',
      headers: energyHeaders(true),
      body: JSON.stringify({ entityId, powerW, timestampMs }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    return (await res.json()) as EnergyEngineSnapshot
  } catch {
    return null
  }
}

export async function resetEnergyEngine(): Promise<boolean> {
  const res = await fetch('./api/energy/reset', {
    method: 'POST',
    headers: energyHeaders(true),
    body: JSON.stringify({ confirm: true }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  return res.ok
}
