import test from 'node:test'
import assert from 'node:assert/strict'
import { auditMonth } from './energyAudit.mjs'

const h = 3600000
const base = Date.parse('2026-10-01T00:00:00+02:00')
const read = (i, kwh, length = 1) => ({
  point: 'sample', startMs: base + i * h, endMs: base + (i + length) * h, kwh, quality: 'measured',
})
const run = (local = [], reference = [], month = '2026-10') =>
  auditMonth({ month, meter: 'sample', tariff: 'example', thresholdsKw: [2, 5, 10, 15, 20], local, reference })

test('one maximum per day and exact boundaries before display rounding', () => {
  for (const [last, tier] of [[3.999999, 2], [4, 3], [4.000001, 3]]) {
    const { local } = run([read(0, 6), read(1, 5.9), read(24, 5), read(48, last)])
    assert.equal(local.tier, tier)
    assert.deepEqual(local.peaks.map(p => p.kwh), [6, 5, last])
    assert.equal(local.provisional, true)
  }
  assert.equal(run([read(0, 6)]).local.tier, null)
  assert.equal(run([read(0, 25), read(24, 25), read(48, 25)]).local.tier, null)
})

test('quarters, signed difference, missing data and true zero', () => {
  const quarters = [0, .25, .5, .75].map(i => read(i, 1, .25))
  const { csv } = run([read(0, 3.9), read(1, 0)], [...quarters, read(1, 1, .25)])
  assert.match(csv, /3.900000,measured,4.000000,measured,-0.100000/)
  assert.match(csv, /0.000000,measured,,partial,/)
  assert.match(csv, /,missing,,missing,/)
  assert.throws(() => run([read(0, 1), ...quarters]), /Overlapping/)
  assert.throws(() => run([{ ...read(0, 1), point: 'other' }]), /Invalid/)
})

test('Oslo daylight saving and separate monthly totals', () => {
  assert.equal(run([], [], '2026-03').local.missingHours, 743)
  const data = Array.from({ length: 745 }, (_, i) => read(i, 2))
  const result = run([{ ...read(0, 1), quality: 'estimated' }], data)
  assert.equal(result.reference.availableKwh, 1490)
  assert.equal(result.reference.tier, 2)
  assert.equal(result.reference.provisional, false)
  assert.equal(result.local.estimatedHours, 1)
  assert.equal(result.csv.match(/2026-10-25 02:00/g).length, 2)
})
