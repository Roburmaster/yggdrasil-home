import type {
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HAEntityState,
  HALogbookEvent,
} from '../types/ha'

export type ActivityCategory = 'automation' | 'climate' | 'control' | 'sensor' | 'other'
export type ActivitySeverity = 'normal' | 'ok' | 'warn' | 'error'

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
  severity?: ActivitySeverity
  detail?: string
  traceRef?: {
    itemId: string
    runId: string
  }
}

export function classifyDomain(domain: string): ActivityCategory {
  if (domain === 'automation' || domain === 'script' || domain === 'scene' || domain === 'trace') return 'automation'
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
    const timeMs = Math.round(ev.when > 1e12 ? ev.when : ev.when * 1000)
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

    // Deduplicate events for the same entity & summary within a 2-second bucket (live vs Recorder).
    // Collapse generic live "triggered" when HA Logbook already recorded "triggered by ...".
    const bucket = Math.floor(timeMs / 2000)
    const msgNorm =
      domain === 'automation' && (ev.message ?? '').toLowerCase().startsWith('triggered')
        ? 'triggered'
        : (ev.message ?? '')
    const dedupKey = `${bucket}|${entityId || name}|${ev.state ?? ''}|${msgNorm}`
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
      severity: 'normal',
    })
  }

  return out.sort((a, b) => b.timeMs - a.timeMs)
}

function formatDurationMs(startMs: number, finishIso?: string): string {
  if (!finishIso) return ''
  const finishMs = Date.parse(finishIso)
  if (!Number.isFinite(finishMs) || finishMs < startMs) return ''
  const diff = finishMs - startMs
  if (diff < 1000) return `${diff} ms`
  if (diff < 60000) return `${(diff / 1000).toFixed(1)} s`
  const mins = Math.floor(diff / 60000)
  const secs = Math.round((diff % 60000) / 1000)
  return `${mins}m ${secs}s`
}

export function normalizeAutomationTraces(
  traces: HAAutomationTraceSummary[],
  states: Record<string, HAEntityState>,
  lang: 'nb' | 'en',
  minTimeMs = 0
): ActivityEntry[] {
  const byItemId = new Map<string, HAEntityState>()
  for (const s of Object.values(states)) {
    if (!s.entity_id.startsWith('automation.')) continue
    const id = String(s.attributes?.id ?? '').trim()
    if (id) byItemId.set(id, s)
  }

  const out: ActivityEntry[] = []

  for (const tr of traces) {
    const startMs = Date.parse(tr.timestamp?.start ?? '')
    if (!Number.isFinite(startMs) || startMs <= 0) continue
    if (minTimeMs > 0 && startMs < minTimeMs) continue

    const entity = byItemId.get(tr.item_id)
    const entityId = entity?.entity_id ?? `automation.${tr.item_id}`
    const name = String(entity?.attributes?.friendly_name || tr.item_id)
    const exec = String(tr.script_execution ?? '').trim()
    const lastStep = String(tr.last_step ?? '').trim()
    const trig = String(tr.trigger ?? '').trim()
    const err = String(tr.error ?? '').trim()
    const dur = formatDurationMs(startMs, tr.timestamp?.finish)

    let severity: ActivitySeverity = 'ok'
    let summary = ''

    if (err || exec === 'error') {
      severity = 'error'
      summary = lang === 'nb'
        ? `FEIL${err ? `: ${err}` : ''}`
        : `ERROR${err ? `: ${err}` : ''}`
    } else if (tr.state === 'running') {
      severity = 'warn'
      summary = lang === 'nb'
        ? `kjører / venter${lastStep ? ` (${lastStep})` : ''}`
        : `running / waiting${lastStep ? ` (${lastStep})` : ''}`
    } else if (exec === 'aborted' || exec === 'cancelled') {
      severity = 'warn'
      summary = lang === 'nb'
        ? `avbrutt (${exec}${lastStep ? ` @ ${lastStep}` : ''})`
        : `aborted (${exec}${lastStep ? ` @ ${lastStep}` : ''})`
    } else if (exec === 'failed_conditions') {
      severity = 'warn'
      summary = lang === 'nb'
        ? 'stoppet i betingelse (failed_conditions)'
        : 'stopped at condition (failed_conditions)'
    } else if (exec === 'failed_single' || exec === 'failed_max_runs') {
      severity = 'warn'
      summary = lang === 'nb'
        ? `hoppet over — kjørte allerede (${exec})`
        : `skipped — already running (${exec})`
    } else if (!trig && lastStep === 'action/0') {
      severity = 'warn'
      summary = lang === 'nb'
        ? 'fullført ved action/0 uten trigger-ID (manuelt kjørt på choose?)'
        : 'finished at action/0 without trigger ID (manual run on choose?)'
    } else {
      severity = 'ok'
      summary = lang === 'nb'
        ? `fullført${dur ? ` (${dur})` : ''}`
        : `finished${dur ? ` (${dur})` : ''}`
    }

    const detailParts: string[] = []
    if (trig) detailParts.push(`trigger: ${trig}`)
    else detailParts.push(lang === 'nb' ? 'trigger: manuell / ingen' : 'trigger: manual / none')
    if (lastStep) detailParts.push(`${lang === 'nb' ? 'siste steg' : 'last step'}: ${lastStep}`)
    if (exec) detailParts.push(`status: ${exec}`)
    if (dur) detailParts.push(dur)

    out.push({
      key: `trace|${tr.item_id}|${tr.run_id}`,
      timeMs: startMs,
      category: 'automation',
      domain: 'trace',
      entityId,
      name,
      summary,
      triggerSource: trig,
      live: tr.state === 'running',
      severity,
      detail: detailParts.join(' · '),
      traceRef: { itemId: tr.item_id, runId: tr.run_id },
    })
  }

  return out.sort((a, b) => b.timeMs - a.timeMs)
}

export function formatTraceDetailAsLines(detail: HAAutomationTraceDetail, locale: string): string[] {
  const lines: string[] = []
  const header = [
    `item_id: ${detail.item_id}`,
    `run_id: ${detail.run_id}`,
    `state: ${detail.state}`,
    detail.script_execution ? `execution: ${detail.script_execution}` : '',
    detail.trigger ? `trigger: ${detail.trigger}` : 'trigger: (none / manual)',
    detail.last_step ? `last_step: ${detail.last_step}` : '',
    detail.error ? `ERROR: ${detail.error}` : '',
  ]
    .filter(Boolean)
    .join(' | ')
  lines.push(header)

  if (!detail.trace || typeof detail.trace !== 'object') return lines

  const flatSteps: Array<{ path: string; ts: string; result?: Record<string, unknown>; error?: string; vars?: Record<string, unknown> }> = []
  for (const [path, list] of Object.entries(detail.trace)) {
    if (!Array.isArray(list)) continue
    for (const step of list) {
      flatSteps.push({
        path,
        ts: step.timestamp ?? '',
        result: step.result,
        error: step.error,
        vars: step.changed_variables,
      })
    }
  }
  flatSteps.sort((a, b) => a.ts.localeCompare(b.ts))

  for (const st of flatSteps) {
    const ms = Date.parse(st.ts)
    const timeStr = Number.isFinite(ms)
      ? new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : st.ts
    const parts = [`${timeStr}  ${st.path}`]
    if (st.result && Object.keys(st.result).length > 0) {
      parts.push(`result=${JSON.stringify(st.result)}`)
    }
    if (st.vars && 'trigger' in st.vars && st.vars.trigger && typeof st.vars.trigger === 'object') {
      const trigObj = st.vars.trigger as Record<string, unknown>
      const trigInfo = [
        trigObj.platform ? `platform=${String(trigObj.platform)}` : '',
        trigObj.id !== undefined ? `id=${String(trigObj.id)}` : '',
        trigObj.now ? `now=${String(trigObj.now)}` : '',
      ].filter(Boolean)
      if (trigInfo.length > 0) parts.push(`trigger{${trigInfo.join(', ')}}`)
    }
    if (st.error) parts.push(`ERROR: ${st.error}`)
    lines.push(parts.join('  '))
  }

  return lines
}

export function mergeActivityEntries(
  logbookEntries: ActivityEntry[],
  traceEntries: ActivityEntry[]
): ActivityEntry[] {
  return [...traceEntries, ...logbookEntries].sort((a, b) => b.timeMs - a.timeMs)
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
      const viaPart = entry.triggerSource && !entry.detail ? ` [${byLabel} ${entry.triggerSource}]` : ''
      const detailPart = entry.detail ? ` — ${entry.detail}` : ''
      return `${ts} | [${entry.domain}] ${entry.name}${idPart}: ${entry.summary}${viaPart}${detailPart}`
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

export function createDemoTraces(nowMs: number): HAAutomationTraceSummary[] {
  const iso = (minAgo: number, plusMs = 0) => new Date(nowMs - minAgo * 60000 + plusMs).toISOString()
  return [
    {
      item_id: 'vanaheim_demo_night_heating',
      run_id: 'demo_run_1',
      state: 'stopped',
      script_execution: 'finished',
      timestamp: { start: iso(2), finish: iso(2, 180) },
      trigger: 'time',
      last_step: 'action/0/choose/0/sequence/0',
    },
  ]
}
