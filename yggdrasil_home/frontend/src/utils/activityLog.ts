import type { HAEntityState, HALogbookEvent } from '../types/ha'

export type ActivityCategory = 'automation' | 'climate' | 'control' | 'sensor' | 'other'

export interface ActivityEntry {
  key: string
  timeMs: number
  category: ActivityCategory
  domain: string
  entityId: string
  name: string
  summary: string
  triggerSource: string
  live: boolean
}

export function classifyDomain(domain: string): ActivityCategory {
  if (domain === 'automation' || domain === 'script' || domain === 'scene') return 'automation'
  if (domain === 'climate' || domain === 'water_heater' || domain === 'fan') return 'climate'
  if (
    domain === 'light' ||
    domain === 'switch' ||
    domain === 'input_boolean' ||
    domain === 'cover' ||
    domain === 'lock' ||
    domain === 'button' ||
    domain === 'input_button'
  ) {
    return 'control'
  }
  if (domain === 'binary_sensor' || domain === 'sensor' || domain === 'person' || domain === 'device_tracker') {
    return 'sensor'
  }
  return 'other'
}

export function normalizeLogbookEvents(
  historyEvents: HALogbookEvent[],
  liveEvents: HALogbookEvent[],
  states: Record<string, HAEntityState>,
  lang: 'nb' | 'en'
): ActivityEntry[] {
  // Prefer history events when deduplicating because HA Logbook includes rich trigger context (context_name).
  const combined: Array<{ ev: HALogbookEvent; live: boolean }> = [
    ...historyEvents.map(ev => ({ ev, live: false })),
    ...liveEvents.map(ev => ({ ev, live: true })),
  ]

  const seen = new Set<string>()
  const out: ActivityEntry[] = []

  for (const { ev, live } of combined) {
    const timeMs = Math.round((ev.when > 1e12 ? ev.when : ev.when * 1000))
    if (!Number.isFinite(timeMs) || timeMs <= 0) continue

    const entityId = ev.entity_id ?? ''
    const domain = ev.domain || (entityId ? entityId.split('.')[0] : '') || 'system'
    const stateObj = entityId ? states[entityId] : undefined
    const name = String(ev.name || stateObj?.attributes?.friendly_name || entityId || domain)

    let summary = ''
    if (ev.message) {
      summary = ev.message === 'triggered'
        ? (lang === 'nb' ? 'utløst' : 'triggered')
        : ev.message
    } else if (ev.state !== undefined && ev.state !== '') {
      summary = `→ ${ev.state}`
    } else {
      summary = lang === 'nb' ? 'aktivert' : 'activated'
    }

    const triggerName =
      ev.context_entity_id_name ||
      (ev.context_entity_id ? String(states[ev.context_entity_id]?.attributes?.friendly_name ?? ev.context_entity_id) : '') ||
      ev.context_name ||
      (ev.context_domain && ev.context_service ? `${ev.context_domain}.${ev.context_service}` : '')

    // Deduplicate events for the same entity & summary within a 2-second bucket (live vs Recorder)
    const bucket = Math.floor(timeMs / 2000)
    const dedupKey = `${bucket}|${entityId || name}|${ev.state ?? ''}|${ev.message ?? ''}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    out.push({
      key: `${timeMs}|${entityId || name}|${out.length}`,
      timeMs,
      category: classifyDomain(domain),
      domain,
      entityId,
      name,
      summary,
      triggerSource: triggerName,
      live,
    })
  }

  return out.sort((a, b) => b.timeMs - a.timeMs)
}

export function formatActivityAsText(
  entries: ActivityEntry[],
  locale: string,
  lang: 'nb' | 'en'
): string {
  const byLabel = lang === 'nb' ? 'via' : 'by'
  return entries
    .map(entry => {
      const ts = new Date(entry.timeMs).toLocaleString(locale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
      const idPart = entry.entityId && entry.entityId !== entry.name ? ` (${entry.entityId})` : ''
      const viaPart = entry.triggerSource ? ` [${byLabel} ${entry.triggerSource}]` : ''
      return `${ts} | [${entry.domain}] ${entry.name}${idPart}: ${entry.summary}${viaPart}`
    })
    .join('\n')
}

export function createDemoLogbookEvents(nowMs: number): HALogbookEvent[] {
  const sec = (minAgo: number) => (nowMs - minAgo * 60000) / 1000
  return [
    {
      when: sec(2),
      domain: 'automation',
      entity_id: 'automation.demo_night_heating',
      name: 'Demo Night Heating',
      message: 'triggered by time',
    },
    {
      when: sec(2),
      domain: 'climate',
      entity_id: 'climate.demo_living_room_heater',
      name: 'Demo Living Room Heater',
      state: 'heat',
      context_name: 'Demo Night Heating',
    },
    {
      when: sec(14),
      domain: 'switch',
      entity_id: 'switch.demo_floor_heater',
      name: 'Demo Floor Heater',
      state: 'off',
      context_name: 'Demo Peak Guard',
    },
    {
      when: sec(31),
      domain: 'light',
      entity_id: 'light.demo_hallway',
      name: 'Demo Hallway Light',
      state: 'on',
      context_name: 'Demo Motion Hallway',
    },
  ]
}
