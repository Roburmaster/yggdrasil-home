import type { HAEntityState } from '../types/ha'

export interface EntityBindings {
  totalPower: string
  voltage: string
  current: string
  cabinetTemp: string
  totalEnergyKwh: string
  hourlyEnergyKwh: string
  dailyEnergyKwh: string
  hourlyForecastKwh: string
  primaryClimate: string
  primaryClimatePower: string
  primaryClimateCurrent: string
  primaryClimateVoltage: string
  peakGuardToggle: string
  savedTempHelper: string
}

export const EMPTY_ENTITY_BINDINGS: EntityBindings = {
  totalPower: '',
  voltage: '',
  current: '',
  cabinetTemp: '',
  totalEnergyKwh: '',
  hourlyEnergyKwh: '',
  dailyEnergyKwh: '',
  hourlyForecastKwh: '',
  primaryClimate: '',
  primaryClimatePower: '',
  primaryClimateCurrent: '',
  primaryClimateVoltage: '',
  peakGuardToggle: '',
  savedTempHelper: '',
}

export const DEMO_ENTITY_BINDINGS: EntityBindings = {
  totalPower: 'sensor.demo_main_power',
  voltage: 'sensor.demo_voltage',
  current: 'sensor.demo_current',
  cabinetTemp: 'sensor.demo_cabinet_temp',
  totalEnergyKwh: 'sensor.demo_total_energy_kwh',
  hourlyEnergyKwh: 'sensor.demo_hourly_energy_kwh',
  dailyEnergyKwh: 'sensor.demo_daily_energy_kwh',
  hourlyForecastKwh: 'sensor.demo_hourly_forecast_kwh',
  primaryClimate: 'climate.demo_living_room_heater',
  primaryClimatePower: 'sensor.demo_living_room_heater_power',
  primaryClimateCurrent: 'sensor.demo_living_room_heater_current',
  primaryClimateVoltage: 'sensor.demo_living_room_heater_voltage',
  peakGuardToggle: 'input_boolean.demo_peak_guard',
  savedTempHelper: 'input_number.demo_saved_temp',
}

// Generiske ekskluderingsmønstre for duplikate/ubrukte rå-målerverdier (HAN/Zigbee)
export const EXCLUDED_ENTITY_PATTERNS = [
  /instantaneous_demand/i,
  /summation_delivered/i,
  /summation_received/i,
  /(fase|phase)_[bc]/i,
  /(spenning|strom|effekt|voltage|current|power)_[bc]$/i,
]

export const EFFEKTVAKT_RULES = {
  cutForecastKwh: 4.6,
  cutForecastMinutes: 2,
  cutHourlyKwh: 4.4,
  cutTargetTempC: 10,
  resetForecastKwh: 3.3,
  resetForecastMinutes: 5,
  targetTierLimitKw: 5.0,
} as const

export interface CapacityTier {
  tier: number
  label: string
  minKw: number
  maxKw: number
  price2027Nok: number | null
}

// Standard norsk kapasitetstrapp (kW)
export const CAPACITY_TIERS: CapacityTier[] = [
  { tier: 1, label: 'Trinn 1 (0–2 kW)', minKw: 0, maxKw: 2, price2027Nok: null },
  { tier: 2, label: 'Trinn 2 (2–5 kW)', minKw: 2, maxKw: 5, price2027Nok: null },
  { tier: 3, label: 'Trinn 3 (5–10 kW)', minKw: 5, maxKw: 10, price2027Nok: null },
  { tier: 4, label: 'Trinn 4 (10–15 kW)', minKw: 10, maxKw: 15, price2027Nok: null },
  { tier: 5, label: 'Trinn 5 (15–20 kW)', minKw: 15, maxKw: 20, price2027Nok: null },
]

function isExcluded(entityId: string): boolean {
  return EXCLUDED_ENTITY_PATTERNS.some((re) => re.test(entityId))
}

function scoreEntity(entity: HAEntityState, patterns: RegExp[]): number {
  const hay = `${entity.entity_id} ${String(entity.attributes.friendly_name ?? '')}`.toLowerCase()
  let score = 0
  patterns.forEach((re, i) => {
    if (re.test(hay)) score += (patterns.length - i) * 10
  })
  if (entity.state !== 'unavailable' && entity.state !== 'unknown') score += 5
  return score
}

function pickBest(list: HAEntityState[], patterns: RegExp[]): string {
  if (list.length === 0) return ''
  const sorted = [...list].sort((a, b) => scoreEntity(b, patterns) - scoreEntity(a, patterns))
  return sorted[0]?.entity_id ?? ''
}

/**
 * Automatisk, generisk oppdagelse av relevante energi- og klimasensorer
 * fra en vilkårlig Home Assistant-instans (ingen hardkodede personlige entity_id-er).
 */
export function autoDetectEntityBindings(states: Record<string, HAEntityState>): EntityBindings {
  const all = Object.values(states).filter((e) => !isExcluded(e.entity_id))
  const sensors = all.filter((e) => e.entity_id.startsWith('sensor.'))

  const powerSensors = sensors.filter(
    (e) =>
      e.attributes.device_class === 'power' ||
      e.attributes.unit_of_measurement === 'W' ||
      e.attributes.unit_of_measurement === 'kW'
  )
  const voltageSensors = sensors.filter(
    (e) => e.attributes.device_class === 'voltage' || e.attributes.unit_of_measurement === 'V'
  )
  const currentSensors = sensors.filter(
    (e) => e.attributes.device_class === 'current' || e.attributes.unit_of_measurement === 'A'
  )
  const energySensors = sensors.filter(
    (e) =>
      e.attributes.device_class === 'energy' ||
      e.attributes.unit_of_measurement === 'kWh' ||
      e.attributes.unit_of_measurement === 'Wh'
  )
  const tempSensors = sensors.filter(
    (e) => e.attributes.device_class === 'temperature' || e.attributes.unit_of_measurement === '°C'
  )

  const totalPower = pickBest(powerSensors, [
    /total.*(effekt|power)|main.*power|grid.*power|han.*(effekt|power)/,
    /meter.*(effekt|power)|pulse.*power|ams.*power/,
  ])

  // Finn hovedmåler-prefiks hvis det finnes (f.eks. meter_reader / pulse / han)
  const meterPrefix = totalPower
    ? totalPower.replace(/^sensor\./, '').replace(/_(total_)?(effekt|power|watt)$/i, '')
    : ''

  const meterRegex = meterPrefix ? new RegExp(meterPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : /meter|han|main|grid/i

  const voltage = pickBest(voltageSensors, [meterRegex, /main|total|grid|meter/])
  const current = pickBest(currentSensors, [meterRegex, /main|total|grid|meter/])
  const cabinetTemp = pickBest(tempSensors, [meterRegex, /sikring|cabinet|panel|meter/])

  const hourlyForecastKwh = pickBest(energySensors, [/prognose|forecast|estimate.*hour/])
  const hourlyEnergyKwh = pickBest(
    energySensors.filter((e) => e.entity_id !== hourlyForecastKwh),
    [/denne_timen|this_hour|hourly|forbruk.*time/]
  )
  const dailyEnergyKwh = pickBest(
    energySensors.filter((e) => e.entity_id !== hourlyForecastKwh && e.entity_id !== hourlyEnergyKwh),
    [/i_dag|today|daily|daglig/]
  )
  const totalEnergyKwh = pickBest(
    energySensors.filter(
      (e) =>
        e.entity_id !== hourlyForecastKwh &&
        e.entity_id !== hourlyEnergyKwh &&
        e.entity_id !== dailyEnergyKwh
    ),
    [/total_kwh|egen_total|total_energy|lifetime|accumulated/, /total|meter|han/]
  )

  const climates = all.filter((e) => e.entity_id.startsWith('climate.'))
  // Velg primær varme-enhet som helst har tilhørende effektmåler
  let primaryClimate = ''
  let primaryClimatePower = ''
  let primaryClimateCurrent = ''
  let primaryClimateVoltage = ''

  for (const c of climates) {
    const base = c.entity_id.replace(/^climate\./, '')
    const pwr = powerSensors.find((s) => s.entity_id.includes(base) && s.entity_id !== totalPower)
    if (pwr) {
      primaryClimate = c.entity_id
      primaryClimatePower = pwr.entity_id
      primaryClimateCurrent =
        currentSensors.find((s) => s.entity_id.includes(base) && s.entity_id !== current)?.entity_id ?? ''
      primaryClimateVoltage =
        voltageSensors.find((s) => s.entity_id.includes(base) && s.entity_id !== voltage)?.entity_id ?? ''
      break
    }
  }
  if (!primaryClimate && climates.length > 0) {
    primaryClimate = climates[0].entity_id
  }

  const inputBooleans = all.filter((e) => e.entity_id.startsWith('input_boolean.'))
  const peakGuardToggle = pickBest(inputBooleans, [/effektkutt|peak_?guard|load_?shed|effektvakt/])

  const inputNumbers = all.filter((e) => e.entity_id.startsWith('input_number.'))
  const savedTempHelper = pickBest(inputNumbers, [/lagret_temp|saved_temp|restore_temp/])

  return {
    totalPower,
    voltage,
    current,
    cabinetTemp,
    totalEnergyKwh,
    hourlyEnergyKwh,
    dailyEnergyKwh,
    hourlyForecastKwh,
    primaryClimate,
    primaryClimatePower,
    primaryClimateCurrent,
    primaryClimateVoltage,
    peakGuardToggle,
    savedTempHelper,
  }
}
