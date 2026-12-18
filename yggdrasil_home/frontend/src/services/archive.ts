export type EnergyRow = {
  startMs: number; endMs: number; source: string; current: boolean
  method: 'integration' | 'recorder'; quality: 'estimated' | 'partial' | 'recorded'
  coverageMs: number | null; peakW: number | null; meanW: number | null; kwh: number
}
export type EventRow = { at: number; code: string; count: number }
export type ArchiveStatus = {
  healthy: boolean; bytes?: number; latest?: number; recorder?: number
  events: EventRow[]; snapshots: { at: number; name: string; kind: 'daily' | 'manual' | 'reset' | 'restore' }[]
  snapshotError: boolean; collector: 'server_ha' | 'client_push'
}

export async function archive<T>(path: string, create = false): Promise<T> {
  const response = await fetch('./api/archive/' + path, {
    method: create ? 'POST' : 'GET', cache: 'no-store',
    ...(create && { headers: { 'Content-Type': 'application/json' }, body: '{"confirm":true}' }),
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw Error()
  return response.json()
}

export async function restoreProjectSnapshot(payload: { name?: string; envelope?: unknown }): Promise<{
  ok: boolean
  safetySnapshot?: string | null
  restoredFields: string[]
  restoredGraphs: number
}> {
  const response = await fetch('./api/archive/restore', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: true, ...payload }),
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

export async function historyRows<T = EnergyRow>(from: number, until: number, span: number) {
  return (await archive<{ rows: T[] }>('history?' + new URLSearchParams({
    from: String(from), until: String(until), span: String(span),
  }))).rows
}

export function exportRows(rows: (EventRow | EnergyRow)[]) {
  const lines = ['at_utc,event,count']
  const iso = (t: number) => new Date(t).toISOString()
  if (rows.length && 'startMs' in rows[0]) {
    lines[0] = 'start_utc,end_utc,source,current,method,quality,coverage_seconds,kwh,mean_w,peak_w'
  }
  for (const row of rows) {
    if ('at' in row) lines.push([iso(row.at),row.code,row.count].join(','))
    else lines.push([iso(row.startMs),iso(row.endMs),row.source,row.current,row.method,row.quality,
      row.coverageMs === null ? '' : row.coverageMs / 1000,row.kwh.toFixed(6),row.meanW?.toFixed(2),row.peakW].join(','))
  }
  return lines.join('\r\n') + '\r\n'
}

export function selectArchive(rows: EnergyRow[]) {
  const complete = rows.filter(r => r.current && r.quality !== 'partial' && r.endMs <= Date.now())
  const recorded = complete.filter(r => r.method === 'recorder')
  if (recorded.length) return { rows: recorded, estimated: false }
  return complete.length ? { rows: complete, estimated: true } : null
}
