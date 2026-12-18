import { it, expect } from 'vitest'
import { exportRows, selectArchive, type EnergyRow } from './archive'

const row: EnergyRow = { current:true, source:'sample', startMs:0,endMs:3600000, method:'integration',
  coverageMs:3600000, peakW:5000, meanW:4900, kwh:4.9, quality:'estimated' }

it('prefers recorded data without counting estimates twice or substituting a previous meter', () => {
  const recorded: EnergyRow = { ...row, method:'recorder',quality:'recorded', kwh:5 }
  expect(selectArchive([row,recorded])?.rows).toEqual([recorded])
  expect(selectArchive([{ ...row, quality:'partial' },{ ...recorded,current:false }])).toBeNull()
  expect(selectArchive([row])?.estimated).toBe(true)
})

it('exports separate quality, power and coverage fields', () => {
  expect(exportRows([row])).toContain('integration,estimated,3600,4.900000,4900.00,5000')
  expect(exportRows([{ at:0, code:'gap', count:2 }])).toContain('1970-01-01T00:00:00.000Z,gap,2')
})
