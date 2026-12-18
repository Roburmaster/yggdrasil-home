import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const HOUR = 3600000
const QUARTER = HOUR / 4
const SCALE = 1_000_000 // micro-kWh, matching the collector's six decimal places
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

// Normalized import energy for one metering point. Never infer a missing value as zero.
function indexReadings(readings, slots, meter) {
  const index = new Map()
  for (const { startMs, endMs, kwh, quality, point } of readings) {
    const duration = endMs - startMs
    const hour = Math.floor(startMs / HOUR) * HOUR
    const units = Math.round(kwh * SCALE)
    if (point !== meter || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)
      || !slots.has(hour) || ![HOUR, QUARTER].includes(duration) || startMs % duration
      || !Number.isFinite(kwh) || kwh < 0 || kwh > 1e6 || Math.abs(kwh * SCALE - units) > 0.0005
      || !['measured', 'estimated', 'partial', 'corrected'].includes(quality)) {
      throw new Error('Invalid reading, precision, metering point or billing period')
    }
    const row = index.get(hour) ?? { units: 0, coverage: 0, quality: new Set() }
    const mask = duration === HOUR ? 15 : 1 << ((startMs - hour) / QUARTER)
    if (row.coverage & mask) throw new Error('Overlapping readings in one source')
    row.coverage |= mask
    row.units += units
    row.quality.add(quality)
    index.set(hour, row)
  }
  return index
}

function summarize(reading) {
  if (!reading) return { units: null, status: 'missing' }
  if (reading.coverage !== 15 || reading.quality.has('partial')) return { units: null, status: 'partial' }
  return { units: reading.units, status: [...reading.quality].sort().join('+') }
}

function monthly(rows, source, thresholds) {
  const days = new Map()
  let total = 0
  let missing = 0
  let estimated = 0
  for (const row of rows) {
    const { units, status } = row[source]
    if (units === null) { missing++; continue }
    if (status.includes('estimated')) estimated++
    total += units
    const day = row.local.slice(0, 10)
    if (!days.has(day) || units > days.get(day).units) days.set(day, { startMs: row.startMs, units })
  }
  const peaks = [...days.values()].sort((a, b) => b.units - a.units).slice(0, 3)
  const sum = peaks.reduce((acc, peak) => acc + peak.units, 0)
  // Compare before rounding. Each threshold is the inclusive start of the next tier.
  const tier = peaks.length === 3 ? 1 + thresholds.filter(t => sum >= 3 * Math.round(t * SCALE)).length : null
  return {
    availableKwh: total / SCALE, missingHours: missing, estimatedHours: estimated,
    peaks: peaks.map(p => ({ startUtc: new Date(p.startMs).toISOString(), kwh: p.units / SCALE })),
    averageKw: peaks.length === 3 ? sum / (3 * SCALE) : null,
    provisional: missing > 0 || estimated > 0,
    tier: tier !== null && tier <= thresholds.length ? tier : null,
  }
}

// thresholdsKw includes the upper limit of the last supported tier.
export function auditMonth({ month, meter, tariff, thresholdsKw, local, reference }) {
  if (typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)
    || typeof meter !== 'string' || !meter.trim() || typeof tariff !== 'string' || !tariff.trim()
    || !Array.isArray(thresholdsKw) || !thresholdsKw.length
    || thresholdsKw.some((v, i) => !Number.isFinite(v) || v <= (thresholdsKw[i - 1] ?? 0)
      || v > 1e6 || Math.abs(v * SCALE - Math.round(v * SCALE)) > 0.0005)) {
    throw new Error('Invalid month, meter or tariff')
  }
  const slots = new Map()
  const base = Date.parse(month + '-01T00:00:00Z')
  for (let t = base - 2 * HOUR; t < base + 31 * 24 * HOUR; t += HOUR) {
    const label = clock.format(t)
    if (label.startsWith(month)) slots.set(t, label)
  }
  const a = indexReadings(local, slots, meter)
  const b = indexReadings(reference, slots, meter)
  const rows = Array.from(slots, ([startMs, label]) => ({
    startMs, local: label, own: summarize(a.get(startMs)), reference: summarize(b.get(startMs)),
  }))
  const header = 'start_utc,end_utc,Europe/Oslo,local_kwh,local_quality,reference_kwh,reference_quality,delta_kwh'
  const value = n => n === null ? '' : (n / SCALE).toFixed(6)
  const lines = rows.map(({ startMs, local, own, reference }) => [
    new Date(startMs).toISOString(), new Date(startMs + HOUR).toISOString(), local,
    value(own.units), own.status, value(reference.units), reference.status,
    own.units === null || reference.units === null ? '' : value(own.units - reference.units),
  ].join(','))
  return {
    month, tariff, thresholdsKw, local: monthly(rows, 'own', thresholdsKw),
    reference: monthly(rows, 'reference', thresholdsKw),
    csv: [header, ...lines, ''].join('\r\n'),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { csv, ...summary } = auditMonth(JSON.parse(await readFile(process.argv[2], 'utf8')))
  process.stdout.write(process.argv[3] === '--csv' ? csv : JSON.stringify(summary, null, 2) + '\n')
}
