import type { HourlyStatEntry } from '../types/ha'
export const clock: Intl.DateTimeFormat
export function monthSlots(month: string): Map<number, string>
export type Reading = HourlyStatEntry & { point: string; quality: 'estimated' | 'measured' | 'partial' | 'corrected' }
export interface Summary {
  availableKwh: number
  missingHours: number
  estimatedHours: number
  peaks: { startUtc: string; kwh: number }[]
  averageKw: number | null
  provisional: boolean
  tier: number | null
}
interface Cell { units: number | null; status: string }
export function auditMonth(input: {
  month: string; meter: string; tariff: string; thresholdsKw: number[]; local: Reading[]; reference: Reading[]
}): {
  month: string; tariff: string; thresholdsKw: number[]; csv: string; local: Summary; reference: Summary
  rows: { startMs: number; local: string; own: Cell; reference: Cell }[]
}
