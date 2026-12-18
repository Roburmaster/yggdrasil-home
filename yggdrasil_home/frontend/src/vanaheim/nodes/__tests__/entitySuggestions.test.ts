import { describe, expect, it } from 'vitest'
import type { HAEntityState } from '../../../types/ha'
import { compileVanaheimGraph } from '../../compiler/compileToHaYaml'
import type { VanaheimGraph } from '../../types/graph'
import { formatEntityLiveBadge, getEntityGroup, getEntityPresets } from '../entityActions'
import { getPinDropSuggestions } from '../pinSuggestions'

const MOCK_STATES: Record<string, HAEntityState> = {
  'climate.demo_heater': {
    entity_id: 'climate.demo_heater',
    state: 'heat',
    attributes: { friendly_name: 'Panel Heater', current_temperature: 20.5, temperature: 22 },
    last_changed: '',
    last_updated: '',
  },
  'light.demo_living': {
    entity_id: 'light.demo_living',
    state: 'off',
    attributes: { friendly_name: 'Living Light' },
    last_changed: '',
    last_updated: '',
  },
  'binary_sensor.demo_motion': {
    entity_id: 'binary_sensor.demo_motion',
    state: 'off',
    attributes: { friendly_name: 'Hall Motion' },
    last_changed: '',
    last_updated: '',
  },
  'sensor.demo_power': {
    entity_id: 'sensor.demo_power',
    state: '1250',
    attributes: { friendly_name: 'Total Power', unit_of_measurement: 'W' },
    last_changed: '',
    last_updated: '',
  },
}

describe('Vanaheim Entity Palette presets & Context-Aware Pin Suggestions', () => {
  it('groups entities cleanly and formats climate/sensor live badges', () => {
    expect(getEntityGroup('climate.demo_heater')).toBe('climate')
    expect(getEntityGroup('light.demo_living')).toBe('light')
    expect(getEntityGroup('binary_sensor.demo_motion')).toBe('binary_sensor')
    expect(getEntityGroup('sensor.demo_power')).toBe('sensor')
    expect(formatEntityLiveBadge(MOCK_STATES['climate.demo_heater'])).toBe('heat 20.5° →22°')
    expect(formatEntityLiveBadge(MOCK_STATES['sensor.demo_power'])).toBe('1250 W')
  })

  it('builds valid HA-compilable nodes from climate, light, and motion presets', () => {
    const motionPreset = getEntityPresets(MOCK_STATES['binary_sensor.demo_motion']).find((p) => p.id === 'bin_trg_on')!
    const heaterPreset = getEntityPresets(MOCK_STATES['climate.demo_heater']).find((p) => p.id === 'climate_set_temp')!
    const lightPreset = getEntityPresets(MOCK_STATES['light.demo_living']).find((p) => p.id === 'light_on')!

    const nTrg = motionPreset.buildNode(MOCK_STATES['binary_sensor.demo_motion'], { x: 0, y: 0 })
    const nHeat = heaterPreset.buildNode(MOCK_STATES['climate.demo_heater'], { x: 300, y: 0 })
    const nLight = lightPreset.buildNode(MOCK_STATES['light.demo_living'], { x: 600, y: 0 })

    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'preset_flow',
      name: 'Preset Flow',
      enabled: true,
      automation: { alias: 'Preset Flow', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [nTrg, nHeat, nLight],
      edges: [
        { id: 'e1', source: nTrg.id, sourceHandle: 'exec_out', target: nHeat.id, targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: nHeat.id, sourceHandle: 'exec_out', target: nLight.id, targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const compiled = compileVanaheimGraph(graph)
    expect(compiled.hasErrors).toBe(false)
    expect(compiled.yaml).toContain('entity_id: binary_sensor.demo_motion')
    expect(compiled.yaml).toContain('action: climate.set_temperature')
    expect(compiled.yaml).toContain('temperature: 22')
    expect(compiled.yaml).toContain('action: light.turn_on')
  })

  it('suggests relevant forward actions and backward triggers/data nodes on pin drop', () => {
    // Dragging forward from exec_out -> suggests heater/light actions + Branch/Delay
    const forwardExec = getPinDropSuggestions({
      fromDirection: 'out',
      fromPinType: 'exec',
      isMacroCanvas: false,
      pinCtx: { variables: [], macros: [] },
      states: MOCK_STATES,
    })
    expect(forwardExec.some((s) => s.id.includes('climate.demo_heater'))).toBe(true)
    expect(forwardExec.some((s) => s.id.includes('light.demo_living'))).toBe(true)
    expect(forwardExec.some((s) => s.id.includes('flow.branch'))).toBe(true)

    // Dragging backward from exec_in -> suggests Time trigger & Motion trigger
    const backwardExec = getPinDropSuggestions({
      fromDirection: 'in',
      fromPinType: 'exec',
      isMacroCanvas: false,
      pinCtx: { variables: [], macros: [] },
      states: MOCK_STATES,
    })
    expect(backwardExec.some((s) => s.id.includes('trigger.time'))).toBe(true)
    expect(backwardExec.some((s) => s.id.includes('binary_sensor.demo_motion'))).toBe(true)

    // Dragging forward from number output -> suggests Compare and Math (never triggers)
    const forwardNumber = getPinDropSuggestions({
      fromDirection: 'out',
      fromPinType: 'number',
      isMacroCanvas: false,
      pinCtx: { variables: [], macros: [] },
      states: MOCK_STATES,
    })
    expect(forwardNumber.some((s) => s.id.includes('data.compare'))).toBe(true)
    expect(forwardNumber.some((s) => s.id.includes('data.math'))).toBe(true)
    expect(forwardNumber.some((s) => s.category === 'trigger')).toBe(false)
  })

  it('supports HA button/input_button entities and custom virtual button triggers', () => {
    const haBtn: HAEntityState = {
      entity_id: 'input_button.demo_goodnight',
      state: '2026-12-18T18:00:00Z',
      attributes: { friendly_name: 'Good Night' },
      last_changed: '',
      last_updated: '',
    }
    expect(getEntityGroup(haBtn.entity_id)).toBe('button')
    const presets = getEntityPresets(haBtn)
    expect(presets.some((p) => p.id === 'button_trg_press')).toBe(true)
    expect(presets.some((p) => p.id === 'button_press_action')).toBe(true)

    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'custom_btn_flow',
      name: 'Custom Button Flow',
      enabled: true,
      automation: { alias: 'Custom Button Flow', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        {
          id: 'btn1',
          type: 'trigger.virtual_button',
          position: { x: 0, y: 0 },
          config: { buttonName: 'Good Night', buttonId: 'good_night', mode: 'event', entity_id: '' },
        },
        {
          id: 'act1',
          type: 'action.call_service',
          position: { x: 300, y: 0 },
          config: { action: 'light.turn_off', entity_id: 'light.demo_living', dataJson: '{}' },
        },
      ],
      edges: [
        { id: 'e1', source: 'btn1', sourceHandle: 'exec_out', target: 'act1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const compiled = compileVanaheimGraph(graph)
    expect(compiled.hasErrors).toBe(false)
    expect(compiled.yaml).toContain('event_type: vanaheim_button_press')
    expect(compiled.yaml).toContain('button_id: good_night')
  })
})
