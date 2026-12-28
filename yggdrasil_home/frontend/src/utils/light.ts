import type { HAEntityState } from '../types/ha'

const COLOR_MODES = ['hs', 'xy', 'rgb', 'rgbw', 'rgbww']
const EFFECT_FEATURE = 4

export interface LightInfo {
  available: boolean
  isOn: boolean
  canDim: boolean
  canTemp: boolean
  canColor: boolean
  effects: string[]
  /** 1–100, or null when off or unknown. */
  brightnessPct: number | null
  minKelvin: number
  maxKelvin: number
  kelvin: number | null
  hs: [number, number] | null
  effect: string | null
  /** The light currently shows a color rather than a white tone. */
  showsColor: boolean
  /** CSS color of the light as it is now. */
  css: string
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function numbers(value: unknown, length: number) {
  return Array.isArray(value) && value.length === length && value.every((v) => num(v) !== null)
    ? (value as number[])
    : null
}

/** HA hue (0–360) and saturation (0–100) at full brightness. */
export function hsCss(hue: number, saturation: number) {
  return `hsl(${Math.round(hue)} 100% ${Math.round(100 - saturation / 2)}%)`
}

/** Approximate screen color of a white tone (Tanner Helland's fit). */
export function kelvinCss(kelvin: number) {
  const k = Math.min(12000, Math.max(1000, kelvin)) / 100
  const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value)))
  const red = k <= 66 ? 255 : 329.7 * (k - 60) ** -0.1332
  const green = k <= 66 ? 99.47 * Math.log(k) - 161.12 : 288.12 * (k - 60) ** -0.0755
  const blue = k >= 66 ? 255 : k <= 19 ? 0 : 138.52 * Math.log(k - 10) - 305.04
  return `rgb(${channel(red)} ${channel(green)} ${channel(blue)})`
}

/** What a light supports and shows, from the attributes Home Assistant reports. */
export function lightInfo(entity: HAEntityState | undefined): LightInfo {
  const a = entity?.attributes ?? {}
  const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes.map(String) : []
  const isOn = entity?.state === 'on'
  const canColor = modes.some((mode) => COLOR_MODES.includes(mode))
  const brightness = isOn ? num(a.brightness) : null
  const kelvin = isOn ? num(a.color_temp_kelvin) : null
  const hs = isOn ? numbers(a.hs_color, 2) : null
  const rgb = isOn ? numbers(a.rgb_color, 3) : null
  const showsColor = isOn && canColor && COLOR_MODES.includes(String(a.color_mode))
  const minKelvin = num(a.min_color_temp_kelvin) ?? 2000
  const maxKelvin = num(a.max_color_temp_kelvin) ?? 6535

  let css = kelvinCss(2700)
  if (showsColor && hs) css = hsCss(hs[0], hs[1])
  else if (kelvin !== null) css = kelvinCss(kelvin)
  else if (rgb) css = `rgb(${rgb.join(' ')})`

  return {
    available: entity !== undefined && (isOn || entity.state === 'off'),
    isOn,
    canDim: modes.some((mode) => mode !== 'onoff' && mode !== 'unknown'),
    canTemp: modes.includes('color_temp') && maxKelvin > minKelvin,
    canColor,
    effects:
      Array.isArray(a.effect_list) && ((num(a.supported_features) ?? 0) & EFFECT_FEATURE) !== 0
        ? a.effect_list.map(String)
        : [],
    brightnessPct: brightness === null ? null : Math.min(100, Math.max(1, Math.round(brightness / 2.55))),
    minKelvin,
    maxKelvin,
    kelvin,
    hs: hs ? [hs[0], hs[1]] : null,
    effect: isOn && typeof a.effect === 'string' ? a.effect : null,
    showsColor,
    css,
  }
}

/** Demo mode: the attributes after light.turn_on with the given data. */
export function demoLightAttributes(attributes: Record<string, unknown>, data: Record<string, unknown>) {
  const next = { ...attributes }
  if (num(data.brightness_pct) !== null) next.brightness = Math.round((Number(data.brightness_pct) * 255) / 100)
  if (num(data.color_temp_kelvin) !== null) {
    Object.assign(next, { color_mode: 'color_temp', color_temp_kelvin: data.color_temp_kelvin, hs_color: null, effect: null })
  }
  if (numbers(data.hs_color, 2)) {
    Object.assign(next, { color_mode: 'hs', hs_color: data.hs_color, color_temp_kelvin: null, effect: null })
  }
  if (typeof data.effect === 'string') next.effect = data.effect
  return next
}
