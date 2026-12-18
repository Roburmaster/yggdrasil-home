import { CAPACITY_TIERS } from '../config/haEntities'
import type { ElviaMonthlySummary, ElviaPeakHour, HourlyStatEntry } from '../types/ha'

const MONTHS_NB = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des']

export function formatLocalDateKey(ms: number): string {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatShortDateNb(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()}. ${MONTHS_NB[d.getMonth()]}`
}

export function formatHourRange(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours()
  const nextH = (h + 1) % 24
  return `${String(h).padStart(2, '0')}:00–${String(nextH).padStart(2, '0')}:00`
}

export function getElviaTier(avgKw: number) {
  for (const t of CAPACITY_TIERS) {
    if (avgKw <= t.maxKw) return t
  }
  return CAPACITY_TIERS[CAPACITY_TIERS.length - 1]
}

/**
 * Beregner Elvia kapasitetsledd:
 * Snitt av de 3 høyeste klokketime-forbrukene (XX:00–XX:59) på 3 ULIKE datoer
 * i inneværende kalendermåned.
 */
export function computeElviaMonthlySummary(
  hourlyEntries: HourlyStatEntry[],
  currentHourKwh: number | null,
  source: 'ha_statistics' | 'hybrid_engine' | 'demo'
): ElviaMonthlySummary {
  const now = new Date()
  const monthStartMs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime()
  const currentHourStartMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    0,
    0,
    0
  ).getTime()

  // Finn høyeste klokketime per lokal dato
  const bestByDate = new Map<string, ElviaPeakHour>()

  for (const entry of hourlyEntries) {
    if (entry.startMs < monthStartMs) continue
    if (!Number.isFinite(entry.kwh) || entry.kwh < 0) continue
    const dateKey = formatLocalDateKey(entry.startMs)
    const existing = bestByDate.get(dateKey)
    if (!existing || entry.kwh > existing.kwh) {
      bestByDate.set(dateKey, {
        dateKey,
        startMs: entry.startMs,
        hourLabel: formatHourRange(entry.startMs),
        dateLabel: formatShortDateNb(entry.startMs),
        kwh: entry.kwh,
      })
    }
  }

  // Inkluder pågående klokketime hvis den slår dagens tidligere topp
  if (currentHourKwh !== null && Number.isFinite(currentHourKwh) && currentHourKwh > 0) {
    const todayKey = formatLocalDateKey(currentHourStartMs)
    const existingToday = bestByDate.get(todayKey)
    if (!existingToday || currentHourKwh > existingToday.kwh) {
      bestByDate.set(todayKey, {
        dateKey: todayKey,
        startMs: currentHourStartMs,
        hourLabel: formatHourRange(currentHourStartMs),
        dateLabel: formatShortDateNb(currentHourStartMs),
        kwh: currentHourKwh,
        isCurrentHour: true,
      })
    }
  }

  const allDayPeaks = Array.from(bestByDate.values()).sort((a, b) => b.kwh - a.kwh)
  const top3 = allDayPeaks.slice(0, 3)
  const daysAbove5Kw = allDayPeaks.filter((p) => p.kwh > 5.0).length

  if (top3.length === 0) {
    return {
      peaks: [],
      averageKw: null,
      tier: null,
      tierLabel: 'Ingen månedshistorikk ennå',
      price2027Nok: null,
      distinctDaysWithData: 0,
      daysAbove5Kw: 0,
      marginTo5Kw: null,
      source: 'insufficient_data',
    }
  }

  const averageKw = top3.reduce((sum, p) => sum + p.kwh, 0) / top3.length
  const tierObj = getElviaTier(averageKw)

  return {
    peaks: top3,
    averageKw,
    tier: tierObj.tier,
    tierLabel: tierObj.label,
    price2027Nok: tierObj.price2027Nok,
    distinctDaysWithData: allDayPeaks.length,
    daysAbove5Kw,
    marginTo5Kw: 5.0 - averageKw,
    source,
  }
}

/**
 * Beregner maks tillatt gjennomsnittseffekt (W) i gjenværende del av timen
 * for å holde totalen under `limitKwh` (f.eks. 5,0 kWh eller 4,6 kWh).
 */
export function computeRemainingPowerBudgetW(
  spentThisHourKwh: number,
  now: Date,
  limitKwh = 5.0
): number | null {
  const elapsedSec = now.getMinutes() * 60 + now.getSeconds()
  const remSec = 3600 - elapsedSec
  if (remSec <= 10) return null
  const remHours = remSec / 3600
  const remainingKwh = limitKwh - spentThisHourKwh
  return Math.round((remainingKwh / remHours) * 1000)
}
