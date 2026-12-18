import { describe, expect, it } from 'vitest'
import { compileVanaheimGraph } from '../compileToHaYaml'
import { importHaYamlToVanaheimGraph } from '../importFromHaYaml'

describe('importHaYamlToVanaheimGraph', () => {
  it('imports a standard HA time + service + wait_for_trigger automation and round-trips cleanly', () => {
    const yaml = `
alias: Heater Evening Schedule
description: Turn heater on then off
triggers:
  - trigger: time
    at: "19:30:00"
actions:
  - action: climate.set_hvac_mode
    target:
      entity_id: climate.demo_heater
    data:
      hvac_mode: heat
  - wait_for_trigger:
      - trigger: time
        at: "20:00:00"
  - action: climate.set_hvac_mode
    target:
      entity_id: climate.demo_heater
    data:
      hvac_mode: "off"
mode: single
`
    const res = importHaYamlToVanaheimGraph(yaml)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.graph.name).toBe('Heater Evening Schedule')
    expect(res.graph.nodes.map((n) => n.type)).toEqual([
      'trigger.time',
      'action.call_service',
      'flow.wait_until_time',
      'action.call_service',
    ])
    const compiled = compileVanaheimGraph(res.graph)
    expect(compiled.hasErrors).toBe(false)
    expect(compiled.yaml).toContain('at: 19:30:00')
    expect(compiled.yaml).toContain('at: 20:00:00')
    expect(compiled.yaml).toContain('climate.set_hvac_mode')
  })

  it('maps top-level time condition into data.time_condition + flow.branch and preserves unknown steps as raw.yaml', () => {
    const yaml = `
alias: Motion Night Light
trigger:
  - platform: state
    entity_id: binary_sensor.demo_motion
    to: "on"
condition:
  - condition: time
    after: "22:00:00"
    before: "06:00:00"
action:
  - service: light.turn_on
    target:
      entity_id: light.demo_hallway
  - choose:
      - conditions: []
        sequence: []
`
    const res = importHaYamlToVanaheimGraph(yaml)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.graph.nodes.some((n) => n.type === 'data.time_condition')).toBe(true)
    expect(res.graph.nodes.some((n) => n.type === 'flow.branch')).toBe(true)
    expect(res.graph.nodes.some((n) => n.type === 'raw.yaml')).toBe(true)
    expect(res.warnings.length).toBeGreaterThan(0)
  })

  it('rejects empty or invalid YAML cleanly', () => {
    expect(importHaYamlToVanaheimGraph('').ok).toBe(false)
    expect(importHaYamlToVanaheimGraph(': [invalid').ok).toBe(false)
  })
})
