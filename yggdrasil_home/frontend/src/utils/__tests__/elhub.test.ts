import { describe, expect, it, vi } from 'vitest'
import { listMonths, parseTable, readTable } from '../elhub'
import { computeElviaMonthlySummary, getElviaTier } from '../../services/elvia'
import { HAWebSocketClient } from '../../services/haWebSocket'

vi.mock('../../services/serverSync', () => ({ checkTabletSession: vi.fn(), sessionProtocol: vi.fn() }))

describe('electricity import', () => {
  it('accepts decimal commas, BOM, quotes, zero and unknown values', () => {
    const table = readTable('\uFEFFFra;Til;Forbruk (kWh);Kvalitet\r\n' +
      '01.01.2025 00:00;01.01.2025 01:00;"4,95";Avlest\n' +
      '01.01.2025 01:00;01.01.2025 02:00;0;Estimert\n' +
      '01.01.2025 02:00;01.01.2025 03:00;;Mangler')
    const { preview } = parseTable(table, 60)
    expect(preview.reference.availableKwh).toBe(4.95)
    expect(preview.reference.estimatedHours).toBe(1)
    expect(preview.reference.missingHours).toBe(742)
    expect(preview.rows[1].reference.units).toBe(0)
    expect(preview.rows[2].reference.units).toBeNull()
  })

  it('handles unpadded workbook labels and chooses one month at a time', () => {
    const table = readTable('Time;Forbruk (kWt)\n2025-1-31 23:00;1\n2025-2-1 0:00;2')
    expect(listMonths(table)).toEqual(['2025-02','2025-01'])
    expect(() => parseTable(table, 60)).toThrow()
    expect(parseTable(table, 60, '2025-02').preview.reference.availableKwh).toBe(2)
  })

  it('aggregates Wh quarters and reports partial hours', () => {
    const table = readTable('Start,Value,Unit\n' +
      ['00:00','00:15','00:30','00:45','01:00'].map(h => '2025-04-01T' + h + ':00+02:00,750,Wh').join('\n'))
    const { preview } = parseTable(table, 15)
    expect(preview.reference.availableKwh).toBe(3)
    expect(preview.rows[1].reference.status).toBe('partial')
    expect(() => parseTable(table, 60)).toThrow()
  })

  it('keeps explicit autumn offsets distinct and flags skipped DST rows', () => {
    const table = readTable('Time;Forbruk\n2025-10-26 02:00+02:00;1\n2025-10-26 02:00+01:00;2')
    expect(parseTable(table,60).preview.reference.availableKwh).toBe(3)
    const spring = parseTable(readTable('Time;Forbruk\n2025-3-30 2:00;4\n2025-3-30 3:00;1'),60)
    expect(spring.skipped).toBe(1)
    expect(spring.preview.reference.provisional).toBe(true)
    expect(spring.preview.reference.availableKwh).toBe(1)
  })

  it.each([
    '2025-01-01 00:00;1;x\n2025-01-01 01:00;2;y',
    '2025-01-01 00:00;1;x\n2025-01-01 00:00;2;x',
    '2025-02-30 00:00;1;x', '2025-01-01 00:00;=3;x', '2025-01-01 00:00;-1;x',
  ])('rejects mixed meters, duplicates or invalid readings (%s)', data => {
    expect(() => parseTable(readTable('Fra;Forbruk;Målepunkt-ID\n' + data),60)).toThrow()
  })

  it('requests a baseline and never assigns a gap to a single hour', async () => {
    const from = Date.parse('2025-02-01T00:00:00Z')
    const h = 3600000
    const client = Object.create(HAWebSocketClient.prototype)
    client.sendCommand = vi.fn().mockResolvedValue({ sample: [
      { start: from - h, sum: 1000 }, { start: from, sum: 2000 },
      { start: from + 2*h, sum: 9000 }, { start: from + 3*h, change: 41000 },
    ] })
    const entries = await client.fetchMonthlyHourlyEnergy('sample', true, { from, until: from + 4*h })
    expect(entries.map((r: { kwh: number }) => r.kwh)).toEqual([1,41])
    expect(client.sendCommand.mock.calls[0][0].start_time).toBe(new Date(from-h).toISOString())
  })
})

describe('live capacity card', () => {
  it('uses inclusive lower limits independently of the 4.9 safety target', () => {
    expect([0,2,4.9,4.999999,5,10,15,20].map(k => getElviaTier(k)?.tier)).toEqual([1,2,2,2,3,4,5,undefined])
  })
  it('uses three distinct Oslo dates without rounding the average first', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2025-01-20T11:00:00Z'))
      const rows = [4.1,4,5.2,5.7].map((kwh,i) => {
        const startMs = Date.parse('2024-12-31T23:00:00Z') + [0,1,24,48][i]*3600000
        return { startMs, endMs: startMs+3600000, kwh }
      })
      expect(computeElviaMonthlySummary(rows.slice(0,3),null,'demo').tier).toBeNull()
      expect(computeElviaMonthlySummary(rows,null,'demo').tier).toBe(3)
      rows[3].kwh -= 0.000001
      expect(computeElviaMonthlySummary(rows,null,'demo').tier).toBe(2)
    } finally { vi.useRealTimers() }
  })
})
