export const HA_ENTITIES = {
  // Eva Meter Reader (1-fase HAN, rådata)
  totalPower: 'sensor.eva_meter_reader_total_effekt',
  voltage: 'sensor.eva_meter_reader_spenning',
  current: 'sensor.eva_meter_reader_strom',
  cabinetTemp: 'sensor.eva_meter_reader_temperatur',

  // Egen energimåling og timeprognose
  totalEnergyKwh: 'sensor.gang_ytre_eva_meter_reader_eva_egen_total_kwh',
  hourlyEnergyKwh: 'sensor.gang_ytre_eva_meter_reader_eva_forbruk_denne_timen',
  dailyEnergyKwh: 'sensor.gang_ytre_eva_meter_reader_eva_forbruk_i_dag',
  hourlyForecastKwh: 'sensor.gang_ytre_eva_prognose_denne_timen',

  // Panelovn TV-rom (Zigbee - Namron AS 5401395)
  tvRoomClimate: 'climate.tv_rom_vegg_ovn_namron_as_5401395',
  tvRoomPower: 'sensor.tv_rom_vegg_ovn_namron_as_5401395_effekt',
  tvRoomCurrent: 'sensor.tv_rom_vegg_ovn_namron_as_5401395_strom',
  tvRoomVoltage: 'sensor.tv_rom_vegg_ovn_namron_as_5401395_spenning',

  // Effektvakt-hjelpere
  effektkuttPrio1: 'input_boolean.effektkutt_prio_1',
  savedTempTvRoom: 'input_number.lagret_temp_tv_rom',
} as const

export const PRIMARY_ENTITY_SET = new Set<string>(Object.values(HA_ENTITIES))

// Eksplisitt ekskluderte Eva-sensorer jf. ha-oppsett.md
export const EXCLUDED_ENTITY_PATTERNS = [
  /eva_meter_reader.*instantaneous_demand/i,
  /eva_meter_reader.*summation_delivered/i,
  /eva_meter_reader.*summation_received/i,
  /eva_meter_reader.*(fase|phase)_[bc]/i,
  /eva_meter_reader.*(spenning|strom|effekt)_[bc]/i,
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

export interface ElviaTier {
  tier: number
  label: string
  minKw: number
  maxKw: number
  price2027Nok: number | null // Kun verifiserte 2027-priser fra ha-oppsett.md
}

export const ELVIA_TIERS: ElviaTier[] = [
  { tier: 1, label: 'Trinn 1 (0–2 kW)', minKw: 0, maxKw: 2, price2027Nok: null },
  { tier: 2, label: 'Trinn 2 (2–5 kW)', minKw: 2, maxKw: 5, price2027Nok: 290 },
  { tier: 3, label: 'Trinn 3 (5–10 kW)', minKw: 5, maxKw: 10, price2027Nok: 480 },
  { tier: 4, label: 'Trinn 4 (10–15 kW)', minKw: 10, maxKw: 15, price2027Nok: null },
  { tier: 5, label: 'Trinn 5 (15–20 kW)', minKw: 15, maxKw: 20, price2027Nok: null },
]
