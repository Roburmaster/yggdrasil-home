import { clock } from '../utils/energyAudit.mjs'
import { CAPACITY_TIERS, EFFEKTVAKT_RULES } from '../config/haEntities'
import type { ElviaMonthlySummary, ElviaPeakHour, HourlyStatEntry } from '../types/ha'

const MONTHS_NB = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des']

export function formatLocalDateKey(ms: number): string {
  return clock.format(ms).slice(0, 10)
}

export function formatShortDateNb(ms: number): string {
  const [, month, day] = formatLocalDateKey(ms).split('-')
  return Number(day) + '. ' + MONTHS_NB[Number(month) - 1]
}

export function formatHourRange(ms: number): string {
  return clock.format(ms).slice(-5) + '–' + clock.format(ms + 3600000).slice(-5)
}

export function getElviaTier(avgKw: number) {
  for (const t of CAPACITY_TIERS) {
    if (avgKw >= t.minKw && avgKw < t.maxKw) return t
  }
  return null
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
  const currentHourStartMs = Math.floor(now.getTime() / 3600000) * 3600000
  const month = formatLocalDateKey(currentHourStartMs).slice(0, 7)

  // Finn høyeste klokketime per lokal dato
  const bestByDate = new Map<string, ElviaPeakHour>()

  for (const entry of hourlyEntries) {
    if (entry.startMs >= currentHourStartMs || !formatLocalDateKey(entry.startMs).startsWith(month)) continue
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
  const daysAbove5Kw = allDayPeaks.filter((p) => p.kwh >= 5).length

  if (top3.length === 0) {
    return {
      peaks: [],
      averageKw: null,
      tier: null,
      tierLabel: 'Ingen månedshistorikk ennå',
      price2027Nok: null,
      distinctDaysWithData: 0,
      daysAbove5Kw: 0,
      targetMarginKw: null,
      source: 'insufficient_data',
    }
  }

  const averageKw = top3.reduce((sum, p) => sum + Math.round(p.kwh * 1e6), 0) / (top3.length * 1e6)
  const tierObj = top3.length === 3 ? getElviaTier(averageKw) : null

  return {
    peaks: top3,
    averageKw,
    tier: tierObj?.tier ?? null,
    tierLabel: tierObj?.label ?? '',
    price2027Nok: tierObj?.price2027Nok ?? null,
    distinctDaysWithData: allDayPeaks.length,
    daysAbove5Kw,
    targetMarginKw: EFFEKTVAKT_RULES.targetTierLimitKw - averageKw,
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
  limitKwh = EFFEKTVAKT_RULES.targetTierLimitKw
): number | null {
  const elapsedSec = now.getMinutes() * 60 + now.getSeconds()
  const remSec = 3600 - elapsedSec
  if (remSec <= 10) return null
  const remHours = remSec / 3600
  const remainingKwh = limitKwh - spentThisHourKwh
  return Math.round((remainingKwh / remHours) * 1000)
}
