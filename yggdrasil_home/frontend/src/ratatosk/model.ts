import type { RatatoskDevice, RatatoskStored, ZhaDevice, ZhaPermitEvent } from './types'

// ---------- New device inbox ----------

/** How far back the inbox looks the first time Ratatosk is opened. */
export const FIRST_RUN_WINDOW_S = 7 * 24 * 3600
export const MAX_DISMISSED = 500

export function parseStored(value: unknown): RatatoskStored | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (typeof raw.acknowledgedAt !== 'number' || !Number.isFinite(raw.acknowledgedAt) || raw.acknowledgedAt < 0) return null
  const dismissed = Array.isArray(raw.dismissed) ? raw.dismissed.filter((id): id is string => typeof id === 'string') : []
  return { acknowledgedAt: raw.acknowledgedAt, dismissed: dismissed.slice(-MAX_DISMISSED) }
}

export function firstRunStored(nowS: number): RatatoskStored {
  return { acknowledgedAt: Math.max(0, nowS - FIRST_RUN_WINDOW_S), dismissed: [] }
}

/** The integration a device belongs to, taken from its first identifier (e.g. "zha", "mqtt"). */
export function integrationOf(device: RatatoskDevice): string {
  const first = device.identifiers?.find(id => Array.isArray(id) && typeof id[0] === 'string')
  return first ? String(first[0]) : ''
}

export function deviceName(device: RatatoskDevice): string {
  return (device.name_by_user || device.name || device.model || device.id).trim()
}

export function hasCreatedAt(devices: RatatoskDevice[]): boolean {
  return devices.some(d => typeof d.created_at === 'number' && Number.isFinite(d.created_at))
}

/** Devices added after the last acknowledgement, newest first. Child devices follow their parent. */
export function newDevices(devices: RatatoskDevice[], stored: RatatoskStored): RatatoskDevice[] {
  const dismissed = new Set(stored.dismissed)
  return devices
    .filter(d => !d.parent_device_id && !d.disabled_by && typeof d.created_at === 'number' &&
      d.created_at > stored.acknowledgedAt && !dismissed.has(d.id))
    .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
}

export function acknowledgeAll(devices: RatatoskDevice[], nowS: number): RatatoskStored {
  // Use Home Assistant's own newest creation time instead of the browser clock, so a device
  // that joins right after this click still counts as new even if the clocks differ.
  const newest = devices.reduce((max, d) => Math.max(max, d.created_at ?? 0), 0)
  return { acknowledgedAt: newest || nowS, dismissed: [] }
}

export function dismissOne(stored: RatatoskStored, deviceId: string): RatatoskStored {
  if (stored.dismissed.includes(deviceId)) return stored
  return { ...stored, dismissed: [...stored.dismissed, deviceId].slice(-MAX_DISMISSED) }
}

// ---------- ZHA network map ----------

export type Role = 'coordinator' | 'router' | 'end'
export type Tone = 'good' | 'fair' | 'weak' | 'unknown'

export interface MapNode {
  id: string
  name: string
  role: Role
  available: boolean
  lqi: number | null
  rssi: number | null
  manufacturer: string
  model: string
  areaId: string | null
  deviceId: string | null
  lastSeen: string | null
  /** Not reported as a neighbour by any device in the last scan. */
  isolated: boolean
}

export interface MapLink {
  id: string
  source: string
  target: string
  /** LQI as reported by source about target, and by target about source. */
  lqiForward: number | null
  lqiBack: number | null
  /** Parent/child links form the tree; siblings are router-to-router mesh links. */
  kind: 'tree' | 'mesh'
}

export interface NetworkGraph {
  nodes: MapNode[]
  links: MapLink[]
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

export function roleOf(deviceType: string | null | undefined): Role {
  const type = (deviceType ?? '').toLowerCase()
  if (type === 'coordinator') return 'coordinator'
  if (type === 'router') return 'router'
  return 'end'
}

export function lqiTone(lqi: number | null): Tone {
  if (lqi === null) return 'unknown'
  if (lqi >= 170) return 'good'
  if (lqi >= 100) return 'fair'
  return 'weak'
}

/** The lower of the two directions, since the weakest direction decides delivery. */
export function linkLqi(link: MapLink): number | null {
  const known = [link.lqiForward, link.lqiBack].filter((n): n is number => n !== null)
  return known.length ? Math.min(...known) : null
}

export function buildGraph(devices: ZhaDevice[]): NetworkGraph {
  const byIeee = new Map<string, ZhaDevice>()
  for (const d of devices) if (d && typeof d.ieee === 'string' && d.ieee) byIeee.set(d.ieee.toLowerCase(), d)
  const links = new Map<string, MapLink>()
  const seen = new Set<string>()
  for (const [ieee, device] of byIeee) {
    for (const neighbor of device.neighbors ?? []) {
      const other = typeof neighbor?.ieee === 'string' ? neighbor.ieee.toLowerCase() : ''
      if (!other || other === ieee || !byIeee.has(other)) continue
      const relation = (neighbor.relationship ?? '').toLowerCase()
      if (relation === 'previouschild' || relation === 'previous_child') continue
      seen.add(ieee)
      seen.add(other)
      const [a, b] = ieee < other ? [ieee, other] : [other, ieee]
      const id = a + '|' + b
      const link = links.get(id) ?? { id, source: a, target: b, lqiForward: null, lqiBack: null, kind: 'mesh' as const }
      const lqi = toNumber(neighbor.lqi)
      if (ieee === a) link.lqiForward = lqi
      else link.lqiBack = lqi
      if (relation === 'parent' || relation === 'child') link.kind = 'tree'
      links.set(id, link)
    }
  }
  const nodes: MapNode[] = [...byIeee].map(([ieee, d]) => ({
    id: ieee,
    name: (d.user_given_name || d.name || d.model || ieee).trim(),
    role: roleOf(d.device_type),
    available: d.available !== false,
    lqi: toNumber(d.lqi),
    rssi: toNumber(d.rssi),
    manufacturer: d.manufacturer ?? '',
    model: d.model ?? '',
    areaId: d.area_id ?? null,
    deviceId: d.device_reg_id ?? null,
    lastSeen: d.last_seen ?? null,
    isolated: !seen.has(ieee),
  }))
  nodes.sort((x, y) => roleRank(x.role) - roleRank(y.role) || x.name.localeCompare(y.name))
  return { nodes, links: [...links.values()] }
}

function roleRank(role: Role) {
  return role === 'coordinator' ? 0 : role === 'router' ? 1 : 2
}

export interface GraphSummary {
  total: number
  routers: number
  ends: number
  offline: number
  weakLinks: number
  isolated: number
}

export function summarize(graph: NetworkGraph): GraphSummary {
  return {
    total: graph.nodes.length,
    routers: graph.nodes.filter(n => n.role === 'router').length,
    ends: graph.nodes.filter(n => n.role === 'end').length,
    offline: graph.nodes.filter(n => !n.available).length,
    weakLinks: graph.links.filter(l => lqiTone(linkLqi(l)) === 'weak').length,
    isolated: graph.nodes.filter(n => n.isolated && n.role !== 'coordinator').length,
  }
}

export type Point = { x: number; y: number }

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967295
}

/**
 * Deterministic force layout (Fruchterman–Reingold) in a width × height box.
 * The coordinator is pinned in the centre; same input always gives the same picture.
 */
export function layoutGraph(graph: NetworkGraph, width = 1000, height = 700, iterations = 300): Map<string, Point> {
  const pos = new Map<string, Point>()
  const n = graph.nodes.length
  if (!n) return pos
  const cx = width / 2
  const cy = height / 2
  const ring = { coordinator: 0, router: 0.3, end: 0.45 }
  for (const node of graph.nodes) {
    const angle = hash(node.id) * Math.PI * 2
    const r = ring[node.role] * Math.min(width, height) * (node.role === 'coordinator' ? 0 : 0.85 + hash(node.id + 'r') * 0.3)
    pos.set(node.id, { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r })
  }
  const pinned = graph.nodes.find(node => node.role === 'coordinator')?.id
  const k = Math.sqrt((width * height) / n) * 0.75
  let temperature = width / 10
  const ids = graph.nodes.map(node => node.id)
  for (let step = 0; step < iterations; step++) {
    const disp = new Map<string, Point>(ids.map(id => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < n; i++) {
      const a = pos.get(ids[i])!
      for (let j = i + 1; j < n; j++) {
        const b = pos.get(ids[j])!
        let dx = a.x - b.x
        let dy = a.y - b.y
        let dist = Math.hypot(dx, dy)
        if (dist < 0.01) { dx = 0.01 * (i - j); dy = 0.01; dist = Math.hypot(dx, dy) }
        const force = (k * k) / dist
        const da = disp.get(ids[i])!
        const db = disp.get(ids[j])!
        da.x += (dx / dist) * force; da.y += (dy / dist) * force
        db.x -= (dx / dist) * force; db.y -= (dy / dist) * force
      }
    }
    for (const link of graph.links) {
      const a = pos.get(link.source)
      const b = pos.get(link.target)
      if (!a || !b) continue
      const dx = a.x - b.x
      const dy = a.y - b.y
      const dist = Math.max(0.01, Math.hypot(dx, dy))
      const force = ((dist * dist) / k) * (link.kind === 'tree' ? 1 : 0.4)
      const da = disp.get(link.source)!
      const db = disp.get(link.target)!
      da.x -= (dx / dist) * force; da.y -= (dy / dist) * force
      db.x += (dx / dist) * force; db.y += (dy / dist) * force
    }
    for (const id of ids) {
      if (id === pinned) continue
      const p = pos.get(id)!
      const d = disp.get(id)!
      // Gentle pull to the centre keeps isolated devices on screen.
      d.x += (cx - p.x) * 0.02 * k / 10
      d.y += (cy - p.y) * 0.02 * k / 10
      const len = Math.max(0.01, Math.hypot(d.x, d.y))
      p.x += (d.x / len) * Math.min(len, temperature)
      p.y += (d.y / len) * Math.min(len, temperature)
      p.x = Math.min(width - 30, Math.max(30, p.x))
      p.y = Math.min(height - 30, Math.max(30, p.y))
    }
    temperature = Math.max(1, temperature * 0.985)
  }
  if (pinned) pos.set(pinned, { x: cx, y: cy })
  return pos
}

// ---------- Pairing ----------

export const PERMIT_DURATIONS = [60, 120, 180, 254] as const

export interface PairingEntry {
  ieee: string
  name: string
  stage: 'joined' | 'interviewing' | 'ready'
  deviceId: string | null
}

/** Folds one `zha/devices/permit` message into the pairing list. Log lines are ignored. */
export function applyPermitEvent(list: PairingEntry[], event: ZhaPermitEvent): PairingEntry[] {
  const info = event?.device_info
  const ieee = typeof info?.ieee === 'string' ? info.ieee.toLowerCase() : ''
  if (!ieee) return list
  const stage = event.type === 'device_joined' ? 'joined'
    : event.type === 'raw_device_initialized' ? 'interviewing'
      : event.type === 'device_fully_initialized' ? 'ready' : null
  if (!stage) return list
  const name = (info?.user_given_name || info?.name || [info?.manufacturer, info?.model].filter(Boolean).join(' ') || '').trim()
  const existing = list.find(entry => entry.ieee === ieee)
  const order = { joined: 0, interviewing: 1, ready: 2 }
  if (!existing) return [...list, { ieee, name, stage, deviceId: info?.device_reg_id ?? null }]
  return list.map(entry => entry.ieee !== ieee ? entry : {
    ...entry,
    name: name || entry.name,
    stage: order[stage] >= order[entry.stage] ? stage : entry.stage,
    deviceId: info?.device_reg_id ?? entry.deviceId,
  })
}
