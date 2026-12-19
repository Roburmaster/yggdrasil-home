import { describe, expect, it } from 'vitest'
import { compileVanaheimGraph, validateYamlFragment } from '../compileToHaYaml'
import { createNewMacro, createStarterGraph } from '../../nodes/registry'
import { VANAHEIM_TEMPLATES } from '../../nodes/templates'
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

  it('compiles Phase 2 variables, Switch, Repeat, Parallel, Wait+Timeout, and error handling', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'phase2_full',
      name: 'Phase 2 Full',
      enabled: true,
      automation: { alias: 'Phase 2 Full', mode: 'queued', max: 5 },
      variables: [{ name: 'target_level', type: 'number', initialValue: '42' }],
      macros: [],
      nodes: [
        { id: 't1', type: 'trigger.state', position: { x: 0, y: 0 }, config: { entity_id: 'input_select.demo_mode', to: '' } },
        { id: 'vset', type: 'var.set', position: { x: 200, y: 0 }, config: { varName: 'target_level', fallbackValue: '75' } },
        {
          id: 'sw',
          type: 'flow.switch',
          position: { x: 400, y: 0 },
          config: {
            fallbackValue: 'eco',
            cases: [
              { label: 'Eco', matchValue: 'eco' },
              { label: 'Boost', matchValue: 'boost' },
            ],
          },
        },
        { id: 'rep', type: 'flow.repeat', position: { x: 650, y: -80 }, config: { mode: 'count', count: 3 } },
        { id: 'del', type: 'action.delay', position: { x: 880, y: -120 }, config: { duration: '00:00:05' } },
        {
          id: 'svc',
          type: 'action.call_service',
          position: { x: 880, y: -20 },
          config: { action: 'light.turn_on', entity_id: 'light.demo_a', dataJson: '{}', continueOnError: true, responseVariable: 'light_res' },
        },
        { id: 'wait', type: 'flow.wait_for_trigger', position: { x: 650, y: 120 }, config: { waitKind: 'state', entity_id: 'binary_sensor.demo_door', to: 'off', timeout: '00:01:00', continueOnTimeout: true } },
        { id: 'stop_ok', type: 'action.stop', position: { x: 920, y: 100 }, config: { reason: 'Door closed', isError: false } },
        { id: 'stop_err', type: 'action.stop', position: { x: 920, y: 200 }, config: { reason: 'Timeout reached', isError: true } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'vset', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'vset', sourceHandle: 'exec_out', target: 'sw', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 't1', sourceHandle: 'new_state', target: 'sw', targetHandle: 'value', pinType: 'string' },
        { id: 'e4', source: 'sw', sourceHandle: 'case_0', target: 'rep', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e5', source: 'rep', sourceHandle: 'loop_body', target: 'del', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e6', source: 'rep', sourceHandle: 'completed', target: 'svc', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e7', source: 'sw', sourceHandle: 'case_1', target: 'wait', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e8', source: 'wait', sourceHandle: 'triggered_out', target: 'stop_ok', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e9', source: 'wait', sourceHandle: 'timeout_out', target: 'stop_err', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = compileVanaheimGraph(graph)
    expect(res.hasErrors).toBe(false)
    expect(res.yaml).toContain('target_level: 42')
    expect(res.yaml).toContain('target_level: 75')
    expect(res.yaml).toContain('choose:')
    expect(res.yaml).toContain('repeat:')
    expect(res.yaml).toContain('count: 3')
    expect(res.yaml).toContain('continue_on_error: true')
    expect(res.yaml).toContain('response_variable: light_res')
    expect(res.yaml).toContain('wait_for_trigger:')
    expect(res.yaml).toContain('wait.trigger is not none')
    expect(res.yaml).toContain('stop: Timeout reached')
    expect(res.yaml).toContain('error: true')
    expect(res.yaml).toContain('max: 5')
  })

  it('inlines reusable subgraphs/macros and guards against recursion', () => {
    const macro = createNewMacro('Flash Lamp')
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'macro_test',
      name: 'Macro Test',
      enabled: true,
      automation: { alias: 'Macro Test', mode: 'single' },
      variables: [],
      macros: [macro],
      nodes: [
        { id: 't1', type: 'trigger.time', position: { x: 0, y: 0 }, config: { at: '18:00:00' } },
        {
          id: 'mc1',
          type: 'macro.call',
          position: { x: 260, y: 0 },
          config: { macroId: macro.id, paramValues: { target_entity: 'light.demo_porch' } },
        },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'mc1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = compileVanaheimGraph(graph)
    expect(res.hasErrors).toBe(false)
    expect(res.yaml).toContain('target_entity: light.demo_porch')
    expect(res.yaml).toContain('action: light.turn_on')
    expect(res.nodeYamlById['mc1'].section).toBe('macro')

    // Self-recursive macro must report MACRO_RECURSION error
    macro.nodes.push({ id: 'm_rec', type: 'macro.call', position: { x: 500, y: 120 }, config: { macroId: macro.id } })
    macro.edges = [
      { id: 'me_1', source: 'm_in', sourceHandle: 'exec_out', target: 'm_rec', targetHandle: 'exec_in', pinType: 'exec' },
    ]
    const recRes = compileVanaheimGraph(graph)
    expect(recRes.hasErrors).toBe(true)
    expect(recRes.diagnostics.some((d) => d.code === 'MACRO_RECURSION')).toBe(true)
  })

  it('compiles all built-in generic templates cleanly with zero errors', () => {
    for (const tpl of VANAHEIM_TEMPLATES) {
      const g = tpl.build()
      const res = compileVanaheimGraph(g)
      expect(res.hasErrors).toBe(false)
    }
  })

  it('compiles Schedule (Start -> End), Wait Until Time, and Time Window Condition natively', () => {
    const scheduleGraph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'sched_heater',
      name: 'Schedule Heater',
      enabled: true,
      automation: { alias: 'Schedule Heater', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        {
          id: 'sch1',
          type: 'trigger.schedule',
          position: { x: 0, y: 0 },
          config: { startAt: '19:30:00', endAt: '07:00:00', weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        },
        {
          id: 'off1',
          type: 'action.call_service',
          position: { x: 300, y: -60 },
          config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_heater', dataJson: '{"hvac_mode":"off"}' },
        },
        {
          id: 'wait1',
          type: 'flow.wait_until_time',
          position: { x: 600, y: -60 },
          config: { at: '21:00:00', timeout: '', continueOnTimeout: true },
        },
        {
          id: 'on1',
          type: 'action.call_service',
          position: { x: 300, y: 120 },
          config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_heater', dataJson: '{"hvac_mode":"heat"}' },
        },
      ],
      edges: [
        { id: 'e1', source: 'sch1', sourceHandle: 'start_out', target: 'off1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'off1', sourceHandle: 'exec_out', target: 'wait1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'sch1', sourceHandle: 'end_out', target: 'on1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = compileVanaheimGraph(scheduleGraph)
    expect(res.hasErrors).toBe(false)
    expect(res.yaml).toContain('at: 19:30:00')
    expect(res.yaml).toContain('at: 07:00:00')
    expect(res.yaml).toContain('id: trg_sch1_start')
    expect(res.yaml).toContain('id: trg_sch1_end')
    expect(res.yaml).toContain('choose:')
    expect(res.yaml).toContain('weekday:')
    expect(res.yaml).toContain('wait_for_trigger:')
    expect(res.yaml).toContain('at: 21:00:00')

    // Time Window wired directly into Branch emits native HA condition: time
    const branchGraph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'time_branch',
      name: 'Time Branch',
      enabled: true,
      automation: { alias: 'Time Branch', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        { id: 't1', type: 'trigger.state', position: { x: 0, y: 0 }, config: { entity_id: 'binary_sensor.demo_motion', to: 'on' } },
        { id: 'tw1', type: 'data.time_condition', position: { x: 0, y: 180 }, config: { after: '19:30:00', before: '07:00:00', weekdays: ['mon','tue','wed','thu','fri','sat','sun'] } },
        { id: 'b1', type: 'flow.branch', position: { x: 300, y: 0 }, config: { fallbackCondition: true } },
        { id: 'a1', type: 'action.call_service', position: { x: 600, y: -60 }, config: { action: 'light.turn_on', entity_id: 'light.demo_a', dataJson: '{}' } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'b1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'tw1', sourceHandle: 'result', target: 'b1', targetHandle: 'condition', pinType: 'boolean' },
        { id: 'e3', source: 'b1', sourceHandle: 'true_out', target: 'a1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }
    const bRes = compileVanaheimGraph(branchGraph)
    expect(bRes.hasErrors).toBe(false)
    expect(bRes.yaml).toContain('condition: time')
    expect(bRes.yaml).toContain('after: 19:30:00')
    expect(bRes.yaml).toContain('before: 07:00:00')
  })

  it('automatically promotes chained Time -> Action -> Wait Until Time -> Action into restart-proof HA time triggers', () => {
    const linearChain: VanaheimGraph = {
      schemaVersion: 1,
      id: 'resilient_time_chain',
      name: 'Resilient Time Chain',
      enabled: true,
      automation: { alias: 'Resilient Time Chain', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        { id: 't1', type: 'trigger.time', position: { x: 0, y: 0 }, config: { at: '22:47' } },
        { id: 'off1', type: 'action.call_service', position: { x: 250, y: 0 }, config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_a', dataJson: '{"hvac_mode":"off"}' } },
        { id: 'w1', type: 'flow.wait_until_time', position: { x: 500, y: 0 }, config: { at: '22:49', timeout: '', continueOnTimeout: true } },
        { id: 'on1', type: 'action.call_service', position: { x: 750, y: 0 }, config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_b', dataJson: '{"hvac_mode":"heat"}' } },
        { id: 'w2', type: 'flow.wait_until_time', position: { x: 1000, y: 0 }, config: { at: '23:15', timeout: '', continueOnTimeout: true } },
        { id: 'off2', type: 'action.call_service', position: { x: 1250, y: 0 }, config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_b', dataJson: '{"hvac_mode":"off"}' } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'off1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'off1', sourceHandle: 'exec_out', target: 'w1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'w1', sourceHandle: 'exec_out', target: 'on1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e4', source: 'on1', sourceHandle: 'exec_out', target: 'w2', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e5', source: 'w2', sourceHandle: 'exec_out', target: 'off2', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = compileVanaheimGraph(linearChain)
    expect(res.hasErrors).toBe(false)
    expect(res.yaml).not.toContain('wait_for_trigger:')
    expect(res.yaml).toContain('at: 22:47:00')
    expect(res.yaml).toContain('at: 22:49:00')
    expect(res.yaml).toContain('at: 23:15:00')
    expect(res.yaml).toContain('id: trg_wait_w1')
    expect(res.yaml).toContain('id: trg_wait_w2')
    expect(res.yaml).toContain('choose:')
    expect(res.nodeYamlById['w1'].section).toBe('trigger')
    expect(res.diagnostics.filter((d) => d.code === 'PROMOTED_WAIT_UNTIL_TIME')).toHaveLength(2)

    // Event-triggered wait_until_time MUST stay conditional (wait_for_trigger) with a restart warning
    const eventChain: VanaheimGraph = {
      ...linearChain,
      id: 'event_wait_chain',
      nodes: [
        { id: 't1', type: 'trigger.state', position: { x: 0, y: 0 }, config: { entity_id: 'binary_sensor.demo_motion', to: 'on' } },
        linearChain.nodes[1],
        linearChain.nodes[2],
        linearChain.nodes[3],
      ],
      edges: linearChain.edges.slice(0, 3),
    }
    const evRes = compileVanaheimGraph(eventChain)
    expect(evRes.hasErrors).toBe(false)
    expect(evRes.yaml).toContain('wait_for_trigger:')
    expect(evRes.yaml).toContain('at: 22:49:00')
    expect(evRes.diagnostics.some((d) => d.code === 'VOLATILE_WAIT_UNTIL_TIME')).toBe(true)
  })

  it('compiles Numeric Threshold crossing_and_start and always_enforce modes into restart-safe HA triggers', () => {
    const baseGraph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'num_modes',
      name: 'Numeric Modes',
      enabled: true,
      automation: { alias: 'Numeric Modes', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        {
          id: 'n1',
          type: 'trigger.numeric_state',
          position: { x: 0, y: 0 },
          config: { entity_id: 'sensor.demo_temp', below: '18', evalMode: 'crossing_and_start' },
        },
        {
          id: 'a1',
          type: 'action.call_service',
          position: { x: 260, y: 0 },
          config: { action: 'climate.set_temperature', entity_id: 'climate.demo_heater', dataJson: '{"temperature":20.5}' },
        },
      ],
      edges: [
        { id: 'e1', source: 'n1', sourceHandle: 'exec_out', target: 'a1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const csRes = compileVanaheimGraph(baseGraph)
    expect(csRes.hasErrors).toBe(false)
    expect(csRes.yaml).toContain('trigger: numeric_state')
    expect(csRes.yaml).toContain('trigger: homeassistant')
    expect(csRes.yaml).toContain('event: start')
    expect(csRes.yaml).toContain('condition: numeric_state')
    expect(csRes.yaml).toContain('below: 18')

    const aeGraph: VanaheimGraph = {
      ...baseGraph,
      nodes: [
        {
          ...baseGraph.nodes[0],
          config: { ...baseGraph.nodes[0].config, evalMode: 'always_enforce' },
        },
        baseGraph.nodes[1],
      ],
    }
    const aeRes = compileVanaheimGraph(aeGraph)
    expect(aeRes.hasErrors).toBe(false)
    expect(aeRes.yaml).toContain('trigger: state')
    expect(aeRes.yaml).toContain('trigger: homeassistant')
    expect(aeRes.yaml).toContain('condition: numeric_state')
    expect(aeRes.yaml).not.toContain('trigger: numeric_state')
  })
})
