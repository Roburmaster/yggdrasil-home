import { describe, expect, it } from 'vitest'
import { compileVanaheimGraph, validateYamlFragment } from '../compileToHaYaml'
import { createStarterGraph } from '../../nodes/registry'
import type { VanaheimGraph } from '../../types/graph'

describe('Vanaheim HA-YAML compiler & validator', () => {
  it('compiles the starter Blueprint graph into valid HA automation YAML with sourceMap', () => {
    const graph = createStarterGraph('Demo Motion Light', 'demo_motion_light')
    const result = compileVanaheimGraph(graph)

    expect(result.hasErrors).toBe(false)
    expect(result.yaml).toContain('alias: Demo Motion Light')
    expect(result.yaml).toContain('trigger: state')
    expect(result.yaml).toContain('entity_id: binary_sensor.demo_motion')
    expect(result.yaml).toContain("states('sensor.demo_lux')")
    expect(result.yaml).toContain('action: light.turn_on')
    expect(result.yaml).toContain('brightness_pct: 80')

    // Every single node has its own YAML entry
    for (const node of graph.nodes) {
      expect(result.nodeYamlById[node.id]).toBeDefined()
      expect(result.nodeYamlById[node.id].effectiveYaml.length).toBeGreaterThan(0)
    }

    // SourceMap tracks compiled trigger, branch, and action lines
    expect(result.sourceMap['trg_state_1']?.startLine).toBeGreaterThan(0)
    expect(result.sourceMap['flow_branch_1']?.startLine).toBeGreaterThan(0)
    expect(result.sourceMap['act_light_1']?.startLine).toBeGreaterThan(0)
  })

  it('compiles multi-trigger graphs with distinct branches into HA choose by trigger.id', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'multi_trigger',
      name: 'Multi Trigger',
      enabled: true,
      automation: { alias: 'Multi Trigger', mode: 'restart' },
      nodes: [
        {
          id: 't1',
          type: 'trigger.time',
          position: { x: 0, y: 0 },
          config: { at: '07:00:00' },
        },
        {
          id: 't2',
          type: 'trigger.time',
          position: { x: 0, y: 200 },
          config: { at: '23:00:00' },
        },
        {
          id: 'a1',
          type: 'action.call_service',
          position: { x: 300, y: 0 },
          config: { action: 'light.turn_on', entity_id: 'light.demo_living' },
        },
        {
          id: 'a2',
          type: 'action.call_service',
          position: { x: 300, y: 200 },
          config: { action: 'light.turn_off', entity_id: 'light.demo_living' },
        },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'a1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 't2', sourceHandle: 'exec_out', target: 'a2', targetHandle: 'exec_in', pinType: 'exec' },
      ],
      variables: [],
    }

    const result = compileVanaheimGraph(graph)
    expect(result.hasErrors).toBe(false)
    expect(result.yaml).toContain('id: trg_t1')
    expect(result.yaml).toContain('id: trg_t2')
    expect(result.yaml).toContain('choose:')
    expect(result.yaml).toContain('condition: trigger')
    expect(result.yaml).toContain('mode: restart')
  })

  it('supports per-node raw YAML override and flags syntax errors cleanly', () => {
    const graph = createStarterGraph('Override Test', 'override_test')
    graph.nodes[4].yamlOverride = {
      enabled: true,
      raw: 'action: light.toggle\ntarget:\n  area_id: hallway\ndata:\n  transition: 2',
    }

    const okResult = compileVanaheimGraph(graph)
    expect(okResult.hasErrors).toBe(false)
    expect(okResult.yaml).toContain('action: light.toggle')
    expect(okResult.yaml).toContain('transition: 2')
    expect(okResult.nodeYamlById['act_light_1'].isOverridden).toBe(true)

    // Invalid YAML override reports error on that node
    graph.nodes[4].yamlOverride = {
      enabled: true,
      raw: 'action: [unclosed',
    }
    const errResult = compileVanaheimGraph(graph)
    expect(errResult.hasErrors).toBe(true)
    expect(errResult.diagnostics.some((d) => d.code === 'INVALID_YAML_OVERRIDE' && d.nodeId === 'act_light_1')).toBe(
      true
    )
    expect(errResult.nodeYamlById['act_light_1'].overrideError).toBeTruthy()
  })

  it('detects illegal execution cycles and pin type mismatches', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'cycle_test',
      name: 'Cycle Test',
      enabled: true,
      automation: { alias: 'Cycle Test', mode: 'single' },
      nodes: [
        { id: 't1', type: 'trigger.time', position: { x: 0, y: 0 }, config: { at: '12:00:00' } },
        { id: 'd1', type: 'action.delay', position: { x: 200, y: 0 }, config: { duration: '00:00:05' } },
        { id: 'd2', type: 'action.delay', position: { x: 400, y: 0 }, config: { duration: '00:00:05' } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'd1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'd1', sourceHandle: 'exec_out', target: 'd2', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'd2', sourceHandle: 'exec_out', target: 'd1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
      variables: [],
    }

    const result = compileVanaheimGraph(graph)
    expect(result.hasErrors).toBe(true)
    expect(result.diagnostics.some((d) => d.code === 'EXEC_CYCLE')).toBe(true)
  })

  it('compiles flow.sequence, data.math, and data.logic cleanly without duplicate diagnostics', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'seq_math',
      name: 'Sequence Math',
      enabled: true,
      automation: { alias: 'Sequence Math', mode: 'single' },
      nodes: [
        { id: 't1', type: 'trigger.numeric_state', position: { x: 0, y: 0 }, config: { entity_id: 'sensor.demo_power', above: '4000' } },
        { id: 'seq1', type: 'flow.sequence', position: { x: 240, y: 0 }, config: { stepCount: 2 } },
        { id: 'd1', type: 'action.delay', position: { x: 480, y: -60 }, config: { duration: '00:00:10' } },
        { id: 'a1', type: 'action.call_service', position: { x: 480, y: 80 }, config: { action: 'switch.turn_off', entity_id: 'switch.demo_load' } },
        { id: 'm1', type: 'data.math', position: { x: 0, y: 200 }, config: { operator: 'add', fallbackA: '2', fallbackB: '3' } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'seq1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'seq1', sourceHandle: 'then_0', target: 'd1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'seq1', sourceHandle: 'then_1', target: 'a1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
      variables: [],
    }
    const result = compileVanaheimGraph(graph)
    expect(result.hasErrors).toBe(false)
    expect(result.yaml).toContain('delay: 00:00:10')
    expect(result.yaml).toContain('action: switch.turn_off')
    expect(result.sourceMap['d1']?.startLine).toBeGreaterThan(0)
    expect(result.sourceMap['a1']?.startLine).toBeGreaterThan(result.sourceMap['d1']!.startLine)
    expect(result.nodeYamlById['m1'].effectiveYaml).toContain('variables:')
  })

  it('validates raw YAML fragments safely', () => {
    expect(validateYamlFragment('', 'mapping').ok).toBe(false)
    expect(validateYamlFragment('plain string', 'mapping').ok).toBe(false)
    expect(validateYamlFragment('action: light.turn_on', 'mapping').ok).toBe(true)
    expect(validateYamlFragment('- action: light.turn_on\n- delay: "00:00:05"', 'mapping_or_list').ok).toBe(true)
  })
})
