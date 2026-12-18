import { CAPACITY_TIERS } from '../config/haEntities'
import { auditMonth, clock, monthSlots, type Reading } from './energyAudit.mjs'

const minute = 60000
function fields(line: string, delimiter: string) {
  const cells = ['']
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cells[cells.length - 1] += '"'; i++ }
      else quoted = !quoted
    } else if (c === delimiter && !quoted) cells.push('')
    else cells[cells.length - 1] += c
  }
  if (quoted || cells.length > 100) throw Error()
  return cells.map(c => c.trim())
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9æøå]/g, '')
export function readTable(text: string) {
  const lines = text.trim().split(/\r\n?|\n/).filter(l => l.trim())
  if (lines.length > 100000 || lines.some(l => l.length > 4096)) throw Error()
  for (let i = 0; i < Math.min(lines.length - 1, 25); i++) {
    const delimiter = lines[i].includes(';') ? ';' : lines[i].includes('\t') ? '\t' : ','
    const headers = fields(lines[i], delimiter)
    const keys = headers.map(normalize)
    const start = keys.findIndex(k => /^(fra|start|dato|tidspunkt|tid$|time$|datetime|timestamp|from)/.test(k))
    const energy = keys.findIndex(k => /^(forbruk|energiforbruk|måleverdi(?!kvalitet|status)|måltforbruk|mengde|verdi|volum|kwh|consumption|value|quantity|uttak|energi$)/.test(k))
    if (headers.length < 2 || start < 0 || (energy < 0 && i + 2 < lines.length && /^\s*(dato|fra|start|time)[;,]/i.test(lines[i + 1]))) continue
    const rows = lines.slice(i + 1).map(l => fields(l, delimiter))
    if (rows.some(r => r.length !== headers.length)) throw Error()
    return { headers, rows, start, energy,
      end: keys.findIndex(k => /^(til$|tildato|tiltid|slutt|end|to$)/.test(k)),
      point: keys.findIndex(k => /^(målepunkt|meteringpoint)/.test(k)),
      quality: keys.findIndex(k => /^(kvalitet|status|quality|måleverdikvalitet)/.test(k)),
      unit: keys.findIndex(k => /^(enhet|unit|måleenhet)/.test(k)),
      time: keys.findIndex(k => /^(klokkeslett|time$|tid$|kl$)/.test(k)),
    }
  }
  throw Error()
}

// Match wall times against both Oslo offsets. Ambiguous autumn times require an explicit offset.
function normalizeDate(value: string) {
  const iso = value.trim().replace(/^(\d{1,2})[./-](\d{1,2})[./-](20\d\d)/, (_, d, m, y) =>
    y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'))
  return iso.replace(/^(20\d\d)-(\d{1,2})-(\d{1,2})/, (_,y,m,d) => y + "-" + m.padStart(2,"0") + "-" + d.padStart(2,"0"))
}

function timestamp(value: string) {
  const iso = normalizeDate(value)
  const match = /^(20\d\d-\d\d-\d\d)[T ,]+(\d{1,2}):(\d\d)(?::00(?:\.0+)?)?\s*(Z|[+-]\d\d:?\d\d)?$/i.exec(iso)
  if (!match) throw Error()
  const label = match[1] + ' ' + match[2].padStart(2,'0') + ':' + match[3]
  const utc = Date.parse(label.replace(' ', 'T') + ':00Z')
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0,16).replace('T',' ') !== label) throw Error()
  if (match[4]) {
    const t = Date.parse(label.replace(' ', 'T') + ':00' + match[4])
    if (!Number.isFinite(t)) throw Error()
    return t
  }
  const possible = [utc - 60 * minute, utc - 120 * minute].filter(t => clock.format(t) === label)
  if (possible.length !== 1) return NaN
  return possible[0]
}

export type Table = ReturnType<typeof readTable>
function rowMonth(value: string) {
  const iso = normalizeDate(value)
  if (/(Z|[+-]\d\d:?\d\d)$/i.test(iso)) return clock.format(timestamp(iso)).slice(0,7)
  if (!/^20\d\d-(0[1-9]|1[0-2])-\d\d/.test(iso)) throw Error()
  return iso.slice(0,7)
}

export function listMonths(table: Table) {
  if (table.start < 0) return []
  return [...new Set(table.rows.map(r => rowMonth(r[table.start])))].sort().reverse()
}

export function parseTable(table: Table, minutes: number, selected?: string, now = Date.now()) {
  const { start, end, energy, rows, point, quality, unit, time } = table
  if (start < 0 || energy < 0 || start === energy || ![15,60].includes(minutes)) throw Error()
  const key = normalize(table.headers[energy])
  if (/produksjon|export|innmating|pris|kroner|målerstand|mwh|kw$/.test(key)) throw Error()
  const meter = point < 0 ? 'single' : rows[0][point]
  if (selected && !/^20\d\d-(0[1-9]|1[0-2])$/.test(selected)) throw Error()
  const month = selected ?? rowMonth(rows[0][start])
  if (!selected && rows.some(r => rowMonth(r[start]) !== month)) throw Error()
  let skipped = 0
  const reference: Reading[] = []
  for (const r of rows) {
    if (point >= 0 && (!meter || r[point] !== meter)) throw Error()
    if (rowMonth(r[start]) !== month) continue
    const startMs = timestamp(r[start] + (time >= 0 && time !== start && !r[start].includes(':') ? ' ' + r[time] : ''))
    const endMs = end < 0 ? startMs + minutes * minute : timestamp(r[end])
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      skipped++
      continue
    }
    const u = unit < 0 ? (key.endsWith('wh') && !key.endsWith('kwh') ? 'wh' : 'kwh') : normalize(r[unit])
    if (!['wh', 'kwh', 'kwt'].includes(u)) throw Error()
    const raw = r[energy].replace(',', '.')
    const missing = !raw || raw === '-'
    if (!missing && !/^\d+(?:\.\d+)?$/.test(raw)) throw Error()
    const status = normalize(r[quality] ?? '')
    reference.push({ point: meter, startMs, endMs, kwh: missing ? 0 : Number(raw) / (u === 'wh' ? 1000 : 1),
      quality: missing || endMs > now || /mangler|missing|ugyldig/.test(status) ? 'partial'
        : /korrigert|corrected/.test(status) ? 'corrected'
        : !status || /^(målt|avlest|measured|validert)$/.test(status) ? 'measured' : 'estimated' })
  }
  if (!reference.length) throw Error()
  const slots = [...monthSlots(month).keys()]
  const input = { meter, month, tariff: 'Elvia', thresholdsKw: CAPACITY_TIERS.map(t => t.maxKw), reference }
  const preview = auditMonth({ ...input, local: [] })
  if (skipped) preview.reference.provisional = true
  return { input, preview, skipped, from: slots[0], until: slots[slots.length - 1] + 3600000 }
}
