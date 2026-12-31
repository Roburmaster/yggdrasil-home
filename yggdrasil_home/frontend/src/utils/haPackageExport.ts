import { stringify } from 'yaml'
import { EFFEKTVAKT_RULES } from '../config/haEntities'
import { EARLIER_LIMIT_KW, powerGoals } from '../config/powerLimit'

const FALLBACK = powerGoals(EARLIER_LIMIT_KW)!

const SENSOR_ID_RE = /^sensor\.[a-z0-9_]{1,128}$/
const CLIMATE_ID_RE = /^climate\.[a-z0-9_]{1,128}$/
const NOTIFY_SERVICE_RE = /^notify\.[a-z0-9_]{1,128}$/

export interface PeakGuardPackageOptions {
  powerEntityId: string
  climateEntityId: string
  includeEnergyHelpers: boolean
  hourlyEnergyEntityId?: string
  hourlyForecastEntityId?: string
  cutForecastKwh: number
  cutForecastMinutes: number
  cutHourlyKwh: number
  cutTargetTempC: number
  resetForecastKwh: number
  resetForecastMinutes: number
  notifyService?: string
}

export interface GeneratedHaPackage {
  filename: string
  yaml: string
  warnings: string[]
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function formatDurationMinutes(minutes: number): string {
  const m = Math.round(clamp(minutes, 1, 60, 2))
  return `00:${String(m).padStart(2, '0')}:00`
}

/**
 * Generates a self-contained Home Assistant Package YAML file (packages/yggdrasil_peak_guard.yaml)
 * containing Peak Guard helpers, optional W -> kWh energy helpers (Left Riemann sum),
 * and HA Core automations so active load shedding runs reliably inside HA Core with zero manual UI setup.
 */
export function generatePeakGuardHaPackage(options: PeakGuardPackageOptions): GeneratedHaPackage {
  const warnings: string[] = []

  const rawPower = options.powerEntityId.trim()
  const powerEntityId = SENSOR_ID_RE.test(rawPower) ? rawPower : 'sensor.main_power_meter'
  if (rawPower && !SENSOR_ID_RE.test(rawPower)) {
    warnings.push(`Invalid power sensor ID "${rawPower}" replaced with placeholder "sensor.main_power_meter".`)
  }

  const rawClimate = options.climateEntityId.trim()
  const climateEntityId = CLIMATE_ID_RE.test(rawClimate) ? rawClimate : 'climate.primary_heater'
  if (rawClimate && !CLIMATE_ID_RE.test(rawClimate)) {
    warnings.push(`Invalid climate entity ID "${rawClimate}" replaced with placeholder "climate.primary_heater".`)
  }

  const rawNotify = (options.notifyService ?? '').trim()
  const notifyService = rawNotify && NOTIFY_SERVICE_RE.test(rawNotify) ? rawNotify : ''
  if (rawNotify && !notifyService) {
    warnings.push(`Invalid notify service "${rawNotify}" omitted (expected notify.<target>).`)
  }

  const includeHelpers = Boolean(options.includeEnergyHelpers)
  const rawHourly = (options.hourlyEnergyEntityId ?? '').trim()
  const rawForecast = (options.hourlyForecastEntityId ?? '').trim()

  const hourlyEntityId = includeHelpers
    ? 'sensor.yggdrasil_energy_hourly'
    : SENSOR_ID_RE.test(rawHourly)
      ? rawHourly
      : 'sensor.yggdrasil_energy_hourly'

  const forecastEntityId = includeHelpers
    ? 'sensor.yggdrasil_hourly_forecast'
    : SENSOR_ID_RE.test(rawForecast)
      ? rawForecast
      : 'sensor.yggdrasil_hourly_forecast'

  const cutForecastKwh = Number(clamp(options.cutForecastKwh, 0.5, 50, FALLBACK.cutForecastKwh).toFixed(2))
  const cutHourlyKwh = Number(clamp(options.cutHourlyKwh, 0.5, 50, FALLBACK.cutHourlyKwh).toFixed(2))
  const cutTargetTempC = Number(clamp(options.cutTargetTempC, 5, 30, EFFEKTVAKT_RULES.cutTargetTempC).toFixed(1))
  const resetForecastKwh = Number(clamp(options.resetForecastKwh, 0.1, 50, FALLBACK.resetForecastKwh).toFixed(2))
  const cutFor = formatDurationMinutes(options.cutForecastMinutes)
  const resetFor = formatDurationMinutes(options.resetForecastMinutes)

  const pkg: Record<string, unknown> = {}

  if (includeHelpers) {
    const forecastTemplate = [
      `{% set spent = states('${hourlyEntityId}') | float(0) %}`,
      `{% set raw_p = states('${powerEntityId}') | float(0) %}`,
      `{% set unit = state_attr('${powerEntityId}', 'unit_of_measurement') %}`,
      `{% set power_kw = raw_p if unit == 'kW' else raw_p / 1000 %}`,
      `{% set rem_h = (3600 - (now().minute * 60 + now().second)) / 3600 %}`,
      `{{ (spent + [power_kw, 0] | max * rem_h) | round(2) }}`,
    ].join('\n')

    pkg.sensor = [
      {
        platform: 'integration',
        name: 'Yggdrasil Energy Total kWh',
        unique_id: 'yggdrasil_energy_total_kwh',
        source: powerEntityId,
        unit_prefix: 'k',
        unit_time: 'h',
        method: 'left',
        round: 3,
      },
    ]

    pkg.utility_meter = {
      yggdrasil_energy_hourly: {
        source: 'sensor.yggdrasil_energy_total_kwh',
        name: 'Yggdrasil Energy Hourly',
        cycle: 'hourly',
      },
      yggdrasil_energy_daily: {
        source: 'sensor.yggdrasil_energy_total_kwh',
        name: 'Yggdrasil Energy Daily',
        cycle: 'daily',
      },
    }

    pkg.template = [
      {
        sensor: [
          {
            name: 'Yggdrasil Hourly Forecast',
            unique_id: 'yggdrasil_hourly_forecast',
            unit_of_measurement: 'kWh',
            state_class: 'measurement',
            state: forecastTemplate,
          },
        ],
      },
    ]
  }

  pkg.input_boolean = {
    yggdrasil_peak_guard_active: {
      name: 'Yggdrasil Peak Guard Active',
      icon: 'mdi:transmission-tower-off',
    },
  }

  pkg.input_number = {
    yggdrasil_peak_guard_saved_temp: {
      name: 'Yggdrasil Peak Guard Saved Temperature',
      min: 5,
      max: 35,
      step: 0.5,
      unit_of_measurement: '°C',
      mode: 'box',
      icon: 'mdi:thermometer-check',
    },
  }

  const cutActions: Record<string, unknown>[] = [
    {
      action: 'input_number.set_value',
      target: { entity_id: 'input_number.yggdrasil_peak_guard_saved_temp' },
      data: {
        value: `{{ state_attr('${climateEntityId}', 'temperature') | float(20) }}`,
      },
    },
    {
      action: 'input_boolean.turn_on',
      target: { entity_id: 'input_boolean.yggdrasil_peak_guard_active' },
    },
    {
      action: 'climate.set_temperature',
      target: { entity_id: climateEntityId },
      data: { temperature: cutTargetTempC },
    },
  ]

  const restoreActions: Record<string, unknown>[] = [
    {
      action: 'climate.set_temperature',
      target: { entity_id: climateEntityId },
      data: {
        temperature: `{{ states('input_number.yggdrasil_peak_guard_saved_temp') | float(20) }}`,
      },
    },
    {
      action: 'input_boolean.turn_off',
      target: { entity_id: 'input_boolean.yggdrasil_peak_guard_active' },
    },
  ]

  if (notifyService) {
    cutActions.push({
      action: notifyService,
      data: {
        title: 'Yggdrasil Peak Guard: Load Cut',
        message: `Lowering ${climateEntityId} to ${cutTargetTempC} °C (forecast: {{ states('${forecastEntityId}') }} kWh).`,
      },
    })
    restoreActions.push({
      action: notifyService,
      data: {
        title: 'Yggdrasil Peak Guard: Restored',
        message: `Restored ${climateEntityId} to {{ states('input_number.yggdrasil_peak_guard_saved_temp') }} °C.`,
      },
    })
  }

  pkg.automation = [
    {
      id: 'yggdrasil_peak_guard_cut',
      alias: 'Yggdrasil Peak Guard - Cut Load',
      description: 'Runs natively in Home Assistant Core to shed heating load before crossing the hourly capacity tier.',
      mode: 'single',
      triggers: [
        {
          trigger: 'numeric_state',
          entity_id: forecastEntityId,
          above: cutForecastKwh,
          for: cutFor,
        },
        {
          trigger: 'numeric_state',
          entity_id: hourlyEntityId,
          above: cutHourlyKwh,
        },
      ],
      conditions: [
        {
          condition: 'state',
          entity_id: 'input_boolean.yggdrasil_peak_guard_active',
          state: 'off',
        },
        {
          condition: 'state',
          entity_id: climateEntityId,
          state: 'heat',
        },
        {
          condition: 'numeric_state',
          entity_id: climateEntityId,
          attribute: 'temperature',
          above: cutTargetTempC,
        },
      ],
      actions: cutActions,
    },
    {
      id: 'yggdrasil_peak_guard_restore',
      alias: 'Yggdrasil Peak Guard - Restore Load',
      description: 'Restores saved heating target at the start of the next clock hour or when forecast drops safely.',
      mode: 'single',
      triggers: [
        {
          trigger: 'time_pattern',
          minutes: 0,
          seconds: 5,
        },
        {
          trigger: 'numeric_state',
          entity_id: forecastEntityId,
          below: resetForecastKwh,
          for: resetFor,
        },
      ],
      conditions: [
        {
          condition: 'state',
          entity_id: 'input_boolean.yggdrasil_peak_guard_active',
          state: 'on',
        },
      ],
      actions: restoreActions,
    },
  ]

  const header = [
    '# Yggdrasil Home — Home Assistant Core Peak Guard Package',
    '# Place this file in: /config/packages/yggdrasil_peak_guard.yaml',
    '# Ensure configuration.yaml contains:',
    '#   homeassistant:',
    '#     packages: !include_dir_named packages',
    '# Active load shedding runs natively inside Home Assistant Core (survives add-on restarts).',
    '',
  ].join('\n')

  const body = stringify(pkg, { indent: 2, lineWidth: 110, singleQuote: false })

  return {
    filename: 'yggdrasil_peak_guard.yaml',
    yaml: `${header}${body}`,
    warnings,
  }
}
