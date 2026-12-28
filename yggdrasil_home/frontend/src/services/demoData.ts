import { DEMO_ENTITY_BINDINGS } from '../config/haEntities'
import type { HAEntityState, HistoryPoint, HourlyStatEntry } from '../types/ha'

/**
 * Generisk, anonym demo-simulering for forhåndsvisning av Yggdrasil Home
 * uten tilkobling til ekte Home Assistant.
 */
export function createInitialDemoStates(now = new Date()): Record<string, HAEntityState> {
  const iso = now.toISOString()
  const heaterW = 920
  const totalPower = 3680
  const voltage = 232.2
  const current = Number((totalPower / voltage).toFixed(1))

  const elapsedH = (now.getMinutes() * 60 + now.getSeconds()) / 3600
  const remH = 1 - elapsedH
  const spentHour = Number(Math.max(0.35, elapsedH * 3.9).toFixed(2))
  const forecastHour = Number((spentHour + (totalPower / 1000) * remH).toFixed(2))

  return {
    [DEMO_ENTITY_BINDINGS.totalPower]: {
      entity_id: DEMO_ENTITY_BINDINGS.totalPower,
      state: String(totalPower),
      attributes: {
        friendly_name: 'Main Meter Total Power',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.voltage]: {
      entity_id: DEMO_ENTITY_BINDINGS.voltage,
      state: String(voltage),
      attributes: {
        friendly_name: 'Main Meter Voltage',
        unit_of_measurement: 'V',
        device_class: 'voltage',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.current]: {
      entity_id: DEMO_ENTITY_BINDINGS.current,
      state: String(current),
      attributes: {
        friendly_name: 'Main Meter Current',
        unit_of_measurement: 'A',
        device_class: 'current',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.cabinetTemp]: {
      entity_id: DEMO_ENTITY_BINDINGS.cabinetTemp,
      state: '23.4',
      attributes: {
        friendly_name: 'Utility Cabinet Temp',
        unit_of_measurement: '°C',
        device_class: 'temperature',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.totalEnergyKwh]: {
      entity_id: DEMO_ENTITY_BINDINGS.totalEnergyKwh,
      state: '1420.510',
      attributes: {
        friendly_name: 'Main Meter Total Energy',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.hourlyEnergyKwh]: {
      entity_id: DEMO_ENTITY_BINDINGS.hourlyEnergyKwh,
      state: String(spentHour),
      attributes: {
        friendly_name: 'Energy This Hour',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.dailyEnergyKwh]: {
      entity_id: DEMO_ENTITY_BINDINGS.dailyEnergyKwh,
      state: '41.60',
      attributes: {
        friendly_name: 'Energy Today',
        unit_of_measurement: 'kWh',
        device_class: 'energy',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.hourlyForecastKwh]: {
      entity_id: DEMO_ENTITY_BINDINGS.hourlyForecastKwh,
      state: String(forecastHour),
      attributes: {
        friendly_name: 'Hourly Forecast',
        unit_of_measurement: 'kWh',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.primaryClimate]: {
      entity_id: DEMO_ENTITY_BINDINGS.primaryClimate,
      state: 'heat',
      attributes: {
        friendly_name: 'Living Room Heater',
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
    [DEMO_ENTITY_BINDINGS.primaryClimatePower]: {
      entity_id: DEMO_ENTITY_BINDINGS.primaryClimatePower,
      state: String(heaterW),
      attributes: {
        friendly_name: 'Living Room Heater Power',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.primaryClimateCurrent]: {
      entity_id: DEMO_ENTITY_BINDINGS.primaryClimateCurrent,
      state: '3.96',
      attributes: {
        friendly_name: 'Living Room Heater Current',
        unit_of_measurement: 'A',
        device_class: 'current',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.primaryClimateVoltage]: {
      entity_id: DEMO_ENTITY_BINDINGS.primaryClimateVoltage,
      state: '232.0',
      attributes: {
        friendly_name: 'Living Room Heater Voltage',
        unit_of_measurement: 'V',
        device_class: 'voltage',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.peakGuardToggle]: {
      entity_id: DEMO_ENTITY_BINDINGS.peakGuardToggle,
      state: 'off',
      attributes: {
        friendly_name: 'Peak Guard Priority 1',
      },
      last_changed: iso,
      last_updated: iso,
    },
    [DEMO_ENTITY_BINDINGS.savedTempHelper]: {
      entity_id: DEMO_ENTITY_BINDINGS.savedTempHelper,
      state: '22.0',
      attributes: {
        friendly_name: 'Saved Heater Temp',
        unit_of_measurement: '°C',
        min: 5,
        max: 35,
        step: 0.5,
      },
      last_changed: iso,
      last_updated: iso,
    },
    'sensor.demo_hallway_plug_power': {
      entity_id: 'sensor.demo_hallway_plug_power',
      state: '24',
      attributes: {
        friendly_name: 'Hallway Smart Plug Power',
        unit_of_measurement: 'W',
        device_class: 'power',
      },
      last_changed: iso,
      last_updated: iso,
    },
    'sensor.demo_climate_temperature': {
      entity_id: 'sensor.demo_climate_temperature',
      state: '21.6',
      attributes: { friendly_name: 'Living Room Climate Temperature', unit_of_measurement: '°C', device_class: 'temperature' },
      last_changed: iso,
      last_updated: iso,
    },
    'sensor.demo_climate_humidity': {
      entity_id: 'sensor.demo_climate_humidity',
      state: '43.8',
      attributes: { friendly_name: 'Living Room Climate Humidity', unit_of_measurement: '%', device_class: 'humidity' },
      last_changed: iso,
      last_updated: iso,
    },
    'sensor.demo_climate_pressure': {
      entity_id: 'sensor.demo_climate_pressure',
      state: '1009',
      attributes: { friendly_name: 'Living Room Climate Pressure', unit_of_measurement: 'hPa', device_class: 'atmospheric_pressure' },
      last_changed: iso,
      last_updated: iso,
    },
    'climate.demo_bedroom_heater': {
      entity_id: 'climate.demo_bedroom_heater',
      state: 'heat',
      attributes: {
        friendly_name: 'Bedroom Panel Heater',
        current_temperature: 17.8,
        temperature: 18.0,
        hvac_action: 'idle',
      },
      last_changed: iso,
      last_updated: iso,
    },
    'light.demo_living_room': {
      entity_id: 'light.demo_living_room',
      state: 'on',
      attributes: {
        friendly_name: 'Living Room Ceiling Light',
        supported_color_modes: ['color_temp', 'hs'],
        color_mode: 'color_temp',
        brightness: 178,
        min_color_temp_kelvin: 2200,
        max_color_temp_kelvin: 6500,
        color_temp_kelvin: 2900,
        hs_color: null,
        effect_list: ['Candle', 'Colorloop', 'Sunrise'],
        effect: null,
        supported_features: 4,
      },
      last_changed: iso,
      last_updated: iso,
    },
    'light.demo_hallway': {
      entity_id: 'light.demo_hallway',
      state: 'on',
      attributes: {
        friendly_name: 'Hallway Dimmer',
        supported_color_modes: ['brightness'],
        color_mode: 'brightness',
        brightness: 102,
      },
      last_changed: iso,
      last_updated: iso,
    },
  }
}

export function createDemoPowerHistory(hoursBack = 6, now = new Date()): Record<string, HistoryPoint[]> {
  const endMs = now.getTime()
  const stepMs = 5 * 60 * 1000
  const count = Math.floor((hoursBack * 3600 * 1000) / stepMs)

  const totalPoints: HistoryPoint[] = []
  const heaterPoints: HistoryPoint[] = []

  for (let i = count; i >= 0; i--) {
    const ts = endMs - i * stepMs
    const d = new Date(ts)
    const hourFrac = d.getHours() + d.getMinutes() / 60

    const base = 1750
    const morningPeak = 1700 * Math.exp(-Math.pow((hourFrac - 7.3) / 1.5, 2))
    const middayLoad = 1150 * Math.exp(-Math.pow((hourFrac - 12.4) / 2.2, 2))
    const afternoonPeak = 2250 * Math.exp(-Math.pow((hourFrac - 16.5) / 1.8, 2))
    const ripple = Math.sin(i * 0.45) * 340 + Math.cos(i * 0.9) * 190

    const heaterOn = Math.sin(i * 0.28) > -0.35
    const heaterW = heaterOn ? 920 + Math.round(Math.sin(i * 0.7) * 18) : 0

    const totalW = Math.max(
      900,
      Math.round(base + morningPeak + middayLoad + afternoonPeak + ripple + (heaterOn ? 300 : -180))
    )

    totalPoints.push({ ts, value: totalW })
    heaterPoints.push({ ts, value: heaterW })
  }

  return {
    [DEMO_ENTITY_BINDINGS.totalPower]: totalPoints,
    [DEMO_ENTITY_BINDINGS.primaryClimatePower]: heaterPoints,
  }
}

/** Plausible curves that end at the current demo value. */
export function createDemoSensorHistory(
  ids: string[], hours: number, states: Record<string, HAEntityState>, now = Date.now()
): Record<string, HistoryPoint[]> {
  const step = 5 * 60 * 1000
  const swing = (ts: number, seed: number) => {
    const hour = ts / 3600000
    return Math.sin((hour / 24) * 2 * Math.PI + seed) * 0.7 + Math.sin(hour / 17 + seed * 3) * 0.6 + Math.sin(hour * 1.9 + seed) * 0.12
  }
  return Object.fromEntries(ids.map(id => {
    const value = Number.parseFloat(states[id]?.state ?? '')
    if (!Number.isFinite(value)) return [id, []]
    const seed = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 7
    const unit = states[id].attributes.unit_of_measurement
    const size = unit === '°C' ? 1.3 : unit === '%' ? 5 : unit === 'hPa' ? 6 : value * 0.15
    const count = Math.round((hours * 3600000) / step)
    return [id, Array.from({ length: count + 1 }, (_, i) => {
      const ts = now - (count - i) * step
      return { ts, value: value + (swing(ts, seed) - swing(now, seed)) * size }
    })]
  }))
}

export function createDemoMonthlyStats(now = new Date()): HourlyStatEntry[] {
  const y = now.getFullYear()
  const m = now.getMonth()
  const today = now.getDate()

  const sampleDayPeaks = [
    { day: 2, hour: 16, kwh: 5.42 },
    { day: 5, hour: 7, kwh: 5.18 },
    { day: 9, hour: 17, kwh: 4.94 },
    { day: 1, hour: 11, kwh: 4.72 },
    { day: 3, hour: 16, kwh: 4.65 },
    { day: 6, hour: 12, kwh: 4.55 },
    { day: 8, hour: 17, kwh: 4.48 },
    { day: 11, hour: 6, kwh: 4.35 },
  ]

  return sampleDayPeaks
    .filter((p) => p.day <= Math.max(today, 12))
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
