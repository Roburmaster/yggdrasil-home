import { describe, expect, it } from 'vitest'
import { compileVanaheimGraph } from '../../compiler/compileToHaYaml'
import { createNewMacro } from '../../nodes/registry'
import { VANAHEIM_TEMPLATES } from '../../nodes/templates'
import {
  formatSimulationAsText,
  formatVirtualClock,
  parseDurationToSeconds,
  simulateVanaheimGraph,
} from '../simulateGraph'
import type { VanaheimGraph } from '../../types/graph'

describe('Vanaheim Dry-Run Simulator & HA Trace path map', () => {
  it('simulates motion light template with mocked low lux and timeout/triggered wait paths', () => {
    const graph = VANAHEIM_TEMPLATES[0].build('Motion Light Sim')

    // Case 1: lux = 20 (< 50) -> turns on light, waits, then turns off
    const darkRun = simulateVanaheimGraph(graph, {
      states: {},
      entityOverrides: { 'sensor.demo_lux': '20' },
      waitOutcome: 'triggered',
    })
    expect(darkRun.stoppedWithError).toBe(false)
    expect(darkRun.visitedNodeIds).toContain('act_light_1')
    expect(darkRun.visitedNodeIds).toContain('wait_clear_1')
    expect(darkRun.visitedNodeIds).toContain('act_light_off_1')
    expect(darkRun.steps.some((s) => s.serviceCall?.action === 'light.turn_on')).toBe(true)
    expect(darkRun.steps.some((s) => s.serviceCall?.action === 'light.turn_off')).toBe(true)
    expect(darkRun.totalVirtualTimeSec).toBeGreaterThan(0)

    // Case 2: lux = 200 (>= 50) -> branch evaluates false, light never turns on
    const brightRun = simulateVanaheimGraph(graph, {
      states: {},
      entityOverrides: { 'sensor.demo_lux': '200' },
      waitOutcome: 'triggered',
    })
    expect(brightRun.visitedNodeIds).toContain('flow_branch_1')
    expect(brightRun.visitedNodeIds).not.toContain('act_light_1')
    expect(brightRun.nodeValuesById['data_cmp_1']?.result).toBe(false)
  })

  it('simulates variables, repeat loops, delays, macros, and continue_on_error faithfully', () => {
    const macro = createNewMacro('Quick Turn On')
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'sim_advanced',
      name: 'Sim Advanced',
      enabled: true,
      automation: { alias: 'Sim Advanced', mode: 'single' },
      variables: [{ name: 'counter', type: 'number', initialValue: '1' }],
      macros: [macro],
      nodes: [
        { id: 't1', type: 'trigger.time', position: { x: 0, y: 0 }, config: { at: '08:00:00' } },
        { id: 'rep', type: 'flow.repeat', position: { x: 200, y: 0 }, config: { mode: 'count', count: 3 } },
        { id: 'd1', type: 'action.delay', position: { x: 400, y: -80 }, config: { duration: '00:00:10' } },
        { id: 'vset', type: 'var.set', position: { x: 400, y: 80 }, config: { varName: 'counter', fallbackValue: '99' } },
        { id: 'mc', type: 'macro.call', position: { x: 620, y: 80 }, config: { macroId: macro.id, paramValues: { target_entity: 'light.demo_a' } } },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'rep', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'rep', sourceHandle: 'loop_body', target: 'd1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'rep', sourceHandle: 'completed', target: 'vset', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e4', source: 'vset', sourceHandle: 'exec_out', target: 'mc', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = simulateVanaheimGraph(graph, {
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
    })

    expect(res.stoppedWithError).toBe(false)
    expect(res.totalVirtualTimeSec).toBe(30)
    expect(res.finalVariables.counter).toBe(99)
    expect(res.steps.some((s) => s.status === 'macro')).toBe(true)
    expect(res.steps.some((s) => s.serviceCall?.action === 'light.turn_on' && s.serviceCall?.target === 'light.demo_a')).toBe(
      true
    )

    // Simulated service error without continue_on_error stops with error
    const errRes = simulateVanaheimGraph(graph, {
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
      simulateServiceError: true,
    })
    expect(errRes.stoppedWithError).toBe(true)
  })

  it('produces exact HA tracePathToNodeId mappings from compiler', () => {
    const graph = VANAHEIM_TEMPLATES[0].build('Trace Map Check')
    const compiled = compileVanaheimGraph(graph)
    expect(compiled.tracePathToNodeId['trigger/0']).toBe('trg_state_1')
    expect(compiled.tracePathToNodeId['action/0']).toBe('flow_branch_1')
    expect(compiled.tracePathToNodeId['action/0/then/0']).toBe('act_light_1')
  })

  it('parses and formats durations safely', () => {
    expect(parseDurationToSeconds('00:02:30')).toBe(150)
    expect(parseDurationToSeconds('45')).toBe(45)
    expect(formatVirtualClock(150)).toBe('+02:30')
    expect(formatVirtualClock(3665)).toBe('+01:01:05')
  })

  it('simulates Schedule Start/End branches, Wait Until Time, and overnight Time Window', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'sim_time_nodes',
      name: 'Sim Time Nodes',
      enabled: true,
      automation: { alias: 'Sim Time Nodes', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        { id: 'sch1', type: 'trigger.schedule', position: { x: 0, y: 0 }, config: { startAt: '19:30:00', endAt: '07:00:00', weekdays: ['mon','tue','wed','thu','fri','sat','sun'] } },
        { id: 'off1', type: 'action.call_service', position: { x: 250, y: -60 }, config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_heater', dataJson: '{"hvac_mode":"off"}' } },
        { id: 'w1', type: 'flow.wait_until_time', position: { x: 500, y: -60 }, config: { at: '21:00:00' } },
        { id: 'on1', type: 'action.call_service', position: { x: 750, y: -60 }, config: { action: 'climate.set_hvac_mode', entity_id: 'climate.demo_heater', dataJson: '{"hvac_mode":"heat"}' } },
        { id: 'end_act', type: 'action.call_service', position: { x: 250, y: 120 }, config: { action: 'light.turn_on', entity_id: 'light.demo_a', dataJson: '{}' } },
      ],
      edges: [
        { id: 'e1', source: 'sch1', sourceHandle: 'start_out', target: 'off1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'off1', sourceHandle: 'exec_out', target: 'w1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'w1', sourceHandle: 'exec_out', target: 'on1', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e4', source: 'sch1', sourceHandle: 'end_out', target: 'end_act', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const startRun = simulateVanaheimGraph(graph, {
      triggerNodeId: 'sch1:start',
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
    })
    expect(startRun.visitedNodeIds).toContain('off1')
    expect(startRun.visitedNodeIds).toContain('w1')
    expect(startRun.visitedNodeIds).toContain('on1')
    expect(startRun.visitedNodeIds).not.toContain('end_act')

    const endRun = simulateVanaheimGraph(graph, {
      triggerNodeId: 'sch1:end',
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
    })
    expect(endRun.visitedNodeIds).toContain('end_act')
    expect(endRun.visitedNodeIds).not.toContain('off1')

    // Default (or :both) runs Start -> End in sequence with real clock delta
    const bothRun = simulateVanaheimGraph(graph, {
      triggerNodeId: 'sch1:both',
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
    })
    expect(bothRun.stoppedWithError).toBe(false)
    expect(bothRun.visitedNodeIds).toContain('off1')
    expect(bothRun.visitedNodeIds).toContain('end_act')
    const logTxt = formatSimulationAsText('Sim Time Nodes', bothRun, 'nb', '2026-12-19T00:30:00.000Z')
    expect(logTxt).toContain('OK (FULLFØRT)')
    expect(logTxt).toContain('climate.demo_heater')
    expect(logTxt).toContain('light.demo_a')
  })

  it('flags unknown entity or invalid JSON data with actionable simulator error logs', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'sim_err',
      name: 'Broken Sim',
      enabled: true,
      automation: { alias: 'Broken Sim', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        { id: 't1', type: 'trigger.time', position: { x: 0, y: 0 }, config: { at: '00:20' } },
        {
          id: 'a1',
          type: 'action.call_service',
          position: { x: 250, y: 0 },
          config: { action: 'climate.set_hvac_mode', entity_id: 'climate.nonexistent', dataJson: '{"hvac_mode":"heat"}' },
        },
      ],
      edges: [
        { id: 'e1', source: 't1', sourceHandle: 'exec_out', target: 'a1', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = simulateVanaheimGraph(graph, {
      states: {
        'climate.demo_heater': {
          entity_id: 'climate.demo_heater',
          state: 'off',
          last_changed: '2026-12-19T00:00:00Z',
          last_updated: '2026-12-19T00:00:00Z',
          attributes: {},
        },
      },
      entityOverrides: {},
      waitOutcome: 'triggered',
    })
    expect(res.stoppedWithError).toBe(true)
    const errText = formatSimulationAsText('Broken Sim', res, 'nb', '2026-12-19T00:30:00.000Z')
    expect(errText).toContain('STOPPET MED FEIL')
    expect(errText).toContain('climate.nonexistent')
  })

  it('simulates all triggers across a multi-trigger graph (Schedule Start+End + Numeric State) in one run', () => {
    const graph: VanaheimGraph = {
      schemaVersion: 1,
      id: 'multi_trg_sim',
      name: 'Temp Control',
      enabled: true,
      automation: { alias: 'Temp Control', mode: 'single' },
      variables: [],
      macros: [],
      nodes: [
        { id: 'sch1', type: 'trigger.schedule', position: { x: 0, y: 0 }, config: { startAt: '01:00', endAt: '06:00' } },
        { id: 'num1', type: 'trigger.numeric_state', position: { x: 300, y: 0 }, config: { entity_id: 'sensor.demo_temp', below: '26' } },
        { id: 'act_night', type: 'action.call_service', position: { x: 150, y: -120 }, config: { action: 'climate.set_temperature', entity_id: 'climate.demo_heater', dataJson: '{"temperature":17.5}' } },
        { id: 'act_day', type: 'action.call_service', position: { x: 300, y: 160 }, config: { action: 'climate.set_temperature', entity_id: 'climate.demo_heater', dataJson: '{"temperature":20.5}' } },
      ],
      edges: [
        { id: 'e1', source: 'sch1', sourceHandle: 'start_out', target: 'act_night', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e2', source: 'sch1', sourceHandle: 'end_out', target: 'act_day', targetHandle: 'exec_in', pinType: 'exec' },
        { id: 'e3', source: 'num1', sourceHandle: 'exec_out', target: 'act_day', targetHandle: 'exec_in', pinType: 'exec' },
      ],
    }

    const res = simulateVanaheimGraph(graph, {
      states: {},
      entityOverrides: {},
      waitOutcome: 'triggered',
    })
    expect(res.stoppedWithError).toBe(false)
    expect(res.visitedNodeIds).toContain('sch1')
    expect(res.visitedNodeIds).toContain('num1')
    expect(res.visitedNodeIds).toContain('act_night')
    expect(res.visitedNodeIds).toContain('act_day')
    expect(res.steps.length).toBe(6)
  })
})
