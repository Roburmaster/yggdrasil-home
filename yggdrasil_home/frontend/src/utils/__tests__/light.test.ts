import { describe, expect, it } from 'vitest'
import type { HAEntityState } from '../../types/ha'
import { demoLightAttributes, hsCss, kelvinCss, lightInfo } from '../light'

const light = (state: string, attributes: Record<string, unknown>): HAEntityState => ({
  entity_id: 'light.demo', state, attributes, last_changed: '', last_updated: '',
})

describe('lightInfo', () => {
  it('offers only what the light supports', () => {
    const caps = (modes?: string[]) => {
      const { canDim, canTemp, canColor } = lightInfo(light('on', { supported_color_modes: modes }))
      return [canDim, canTemp, canColor]
    }
    expect(caps(undefined)).toEqual([false, false, false])
    expect(caps(['onoff'])).toEqual([false, false, false])
    expect(caps(['brightness'])).toEqual([true, false, false])
    expect(caps(['color_temp'])).toEqual([true, true, false])
    expect(caps(['color_temp', 'xy'])).toEqual([true, true, true])
    expect(caps(['rgbw'])).toEqual([true, false, true])
  })

  it('reads brightness, and never reports 0 % for a light that is on', () => {
    expect(lightInfo(light('on', { brightness: 255 })).brightnessPct).toBe(100)
    expect(lightInfo(light('on', { brightness: 1 })).brightnessPct).toBe(1)
    expect(lightInfo(light('on', { brightness: null })).brightnessPct).toBeNull()
    expect(lightInfo(light('off', { brightness: 128 })).brightnessPct).toBeNull()
  })

  it('separates white tones from colors', () => {
    const modes = { supported_color_modes: ['color_temp', 'hs'] }
    // Home Assistant also reports hs_color for white tones.
    const white = lightInfo(light('on', { ...modes, color_mode: 'color_temp', color_temp_kelvin: 2700, hs_color: [28, 65] }))
    expect([white.showsColor, white.css]).toEqual([false, kelvinCss(2700)])
    const blue = lightInfo(light('on', { ...modes, color_mode: 'hs', color_temp_kelvin: null, hs_color: [240, 100] }))
    expect([blue.showsColor, blue.css]).toEqual([true, hsCss(240, 100)])
  })

  it('lists effects only when the light supports them, and marks missing lights', () => {
    expect(lightInfo(light('on', { effect_list: ['Candle'], supported_features: 4 })).effects).toEqual(['Candle'])
    expect(lightInfo(light('on', { effect_list: ['Candle'], supported_features: 32 })).effects).toEqual([])
    expect(lightInfo(light('unavailable', {})).available).toBe(false)
    expect(lightInfo(undefined).available).toBe(false)
  })
})

it('demo lights follow turn_on data', () => {
  const color = demoLightAttributes({ color_temp_kelvin: 2700 }, { hs_color: [120, 100] })
  expect(color).toMatchObject({ color_mode: 'hs', hs_color: [120, 100], color_temp_kelvin: null })
  expect(demoLightAttributes(color, { brightness_pct: 50 })).toMatchObject({ brightness: 128, color_mode: 'hs' })
})
