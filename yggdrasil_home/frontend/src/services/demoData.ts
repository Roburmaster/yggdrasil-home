import { HA_ENTITIES } from '../config/haEntities'
import type { HAEntityState, HistoryPoint, HourlyStatEntry } from '../types/ha'

/**
 * Realistisk simulering basert på enheter og verdier dokumentert i ha-oppsett.md.
 * Brukes kun i Demo-modus før brukeren kobler til egen Home Assistant-instans.
 */
export function createInitialDemoStates(now = new Date()): Record<string, HAEntityState> {
  const iso = now.toISOString()
  const tvPower = 935
  const totalPower = 3840
  const voltage = 232.4
  const current = Number((totalPower / voltage).toFixed(1))

  const elapsedH = (now.getMinutes() * 60 + now.getSeconds()) / 3600
  const remH = 1 - elapsedH
  const spentHour = Number((Math.max(0.35, elapsedH * 4.1)).toFixed(2))
  const forecastHour = Number((spentHour + (totalPower / 1000) * remH).toFixed(2))

  return {
    [HA_ENTITIES.totalPower]: {
      entity_id: HA_ENTITIES.totalPower,
      state: String(totalPower),
      attributes: {
        friendly_name: 'Eva Meter Reader Total effekt',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.voltage]: {
      entity_id: HA_ENTITIES.voltage,
      state: String(voltage),
      attributes: {
        friendly_name: 'Eva Meter Reader Spenning',
        unit_of_measurement: 'V',
        device_class: 'voltage',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.current]: {
      entity_id: HA_ENTITIES.current,
      state: String(current),
      attributes: {
        friendly_name: 'Eva Meter Reader Strøm',
        unit_of_measurement: 'A',
        device_class: 'current',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.cabinetTemp]: {
      entity_id: HA_ENTITIES.cabinetTemp,
      state: '24.8',
      attributes: {
        friendly_name: 'Eva Meter Reader Temperatur',
        unit_of_measurement: '°C',
        device_class: 'temperature',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.totalEnergyKwh]: {
      entity_id: HA_ENTITIES.totalEnergyKwh,
      state: '1842.635',
      attributes: {
        friendly_name: 'Eva egen total kWh',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.hourlyEnergyKwh]: {
      entity_id: HA_ENTITIES.hourlyEnergyKwh,
      state: String(spentHour),
      attributes: {
        friendly_name: 'Eva forbruk denne timen',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.dailyEnergyKwh]: {
      entity_id: HA_ENTITIES.dailyEnergyKwh,
      state: '46.82',
      attributes: {
        friendly_name: 'Eva forbruk i dag',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.hourlyForecastKwh]: {
      entity_id: HA_ENTITIES.hourlyForecastKwh,
      state: String(forecastHour),
      attributes: {
        friendly_name: 'Eva prognose denne timen',
        unit_of_measurement: 'kWh',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.tvRoomClimate]: {
      entity_id: HA_ENTITIES.tvRoomClimate,
      state: 'heat',
      attributes: {
        friendly_name: 'Vegg ovn TV-rom (Namron 5401395)',
        current_temperature: 21.4,
        temperature: 22.0,
        min_temp: 5,
        max_temp: 35,
        hvac_action: 'heating',
        hvac_modes: ['off', 'heat'],
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.tvRoomPower]: {
      entity_id: HA_ENTITIES.tvRoomPower,
      state: String(tvPower),
      attributes: {
        friendly_name: 'TV-rom ovn Effekt',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.tvRoomCurrent]: {
      entity_id: HA_ENTITIES.tvRoomCurrent,
      state: '4.03',
      attributes: {
        friendly_name: 'TV-rom ovn Strøm',
        unit_of_measurement: 'A',
        device_class: 'current',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.tvRoomVoltage]: {
      entity_id: HA_ENTITIES.tvRoomVoltage,
      state: '232.1',
      attributes: {
        friendly_name: 'TV-rom ovn Spenning',
        unit_of_measurement: 'V',
        device_class: 'voltage',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.effektkuttPrio1]: {
      entity_id: HA_ENTITIES.effektkuttPrio1,
      state: 'off',
      attributes: {
        friendly_name: 'Effektkutt Prio 1',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [HA_ENTITIES.savedTempTvRoom]: {
      entity_id: HA_ENTITIES.savedTempTvRoom,
      state: '22.0',
      attributes: {
        friendly_name: 'Lagret temp TV-rom',
        unit_of_measurement: '°C',
        min: 5,
        max: 35,
        step: 0.5,
      },
      last_changed: iso,
      last_updated: iso,
    },
    // Eksempel på andre enheter i oppsettet for å vise auto-discovery
    'sensor.gang_ytre_namron_as_4512766_effekt': {
      entity_id: 'sensor.gang_ytre_namron_as_4512766_effekt',
      state: '18',
      attributes: {
        friendly_name: 'Gang ytre Namron 16A Smartplugg Effekt',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    'climate.soverom_panel_heater_pro': {
      entity_id: 'climate.soverom_panel_heater_pro',
      state: 'heat',
      attributes: {
        friendly_name: 'Soverom Panel Heater Pro (WiFi/Tuya)',
        current_temperature: 17.5,
        temperature: 18.0,
        hvac_action: 'idle',
      },
      last_changed: iso,
      last_updated: iso,
    },
  }
}

export function createDemoPowerHistory(hoursBack = 6, now = new Date()): Record<string, HistoryPoint[]> {
  const endMs = now.getTime()
  const stepMs = 5 * 60 * 1000 // hvert 5. minutt for jevn demo-kurve
  const count = Math.floor((hoursBack * 3600 * 1000) / stepMs)

  const totalPoints: HistoryPoint[] = []
  const tvPoints: HistoryPoint[] = []

  for (let i = count; i >= 0; i--) {
    const ts = endMs - i * stepMs
    const d = new Date(ts)
    const hourFrac = d.getHours() + d.getMinutes() / 60

    // Realistisk norsk døgnprofil med morgen- og ettermiddagstopp
    const base = 1850
    const morningPeak = 1800 * Math.exp(-Math.pow((hourFrac - 7.3) / 1.5, 2))
    const middayLoad = 1200 * Math.exp(-Math.pow((hourFrac - 12.4) / 2.2, 2))
    const afternoonPeak = 2400 * Math.exp(-Math.pow((hourFrac - 16.5) / 1.8, 2))
    const ripple = Math.sin(i * 0.45) * 380 + Math.cos(i * 0.9) * 210

    const tvOn = Math.sin(i * 0.28) > -0.35
    const tvW = tvOn ? 935 + Math.round(Math.sin(i * 0.7) * 18) : 0

    const totalW = Math.max(950, Math.round(base + morningPeak + middayLoad + afternoonPeak + ripple + (tvOn ? 350 : -200)))

    totalPoints.push({ ts, value: totalW })
    tvPoints.push({ ts, value: tvW })
  }

  return {
    [HA_ENTITIES.totalPower]: totalPoints,
    [HA_ENTITIES.tvRoomPower]: tvPoints,
  }
}

/**
 * Demo-månedshistorikk basert på desember 2026-tallene dokumentert i ha-oppsett.md
 * (topp 3: 6.04, 5.70, 5.64 → snitt 5.79 kW).
 */
export function createDemoMonthlyStats(now = new Date()): HourlyStatEntry[] {
  const y = now.getFullYear()
  const m = now.getMonth()
  const today = now.getDate()

  const sampleDayPeaks = [
    { day: 2, hour: 16, kwh: 6.04 },
    { day: 5, hour: 7, kwh: 5.7 },
    { day: 9, hour: 15, kwh: 5.64 },
    { day: 1, hour: 11, kwh: 5.38 },
    { day: 3, hour: 16, kwh: 5.21 },
    { day: 6, hour: 12, kwh: 5.15 },
    { day: 8, hour: 17, kwh: 5.12 },
    { day: 11, hour: 6, kwh: 5.08 },
    { day: 13, hour: 15, kwh: 5.04 },
    { day: 4, hour: 13, kwh: 4.72 },
    { day: 7, hour: 14, kwh: 4.65 },
    { day: 10, hour: 16, kwh: 4.88 },
    { day: 12, hour: 11, kwh: 4.54 },
    { day: 14, hour: 17, kwh: 4.91 },
    { day: 15, hour: 16, kwh: 4.62 },
  ]

  return sampleDayPeaks
    .filter((p) => p.day <= Math.max(today, 15))
    .map((p) => {
      const safeDay = Math.min(p.day, Math.max(1, today))
      const startMs = new Date(y, m, safeDay, p.hour, 0, 0, 0).getTime()
      return {
        startMs,
        endMs: startMs + 3600 * 1000,
        kwh: p.kwh,
      }
    })
}
