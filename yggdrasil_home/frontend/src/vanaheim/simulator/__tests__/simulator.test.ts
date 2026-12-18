import { describe, expect, it } from 'vitest'
import { compileVanaheimGraph } from '../../compiler/compileToHaYaml'
import { createNewMacro } from '../../nodes/registry'
import { VANAHEIM_TEMPLATES } from '../../nodes/templates'
import { formatVirtualClock, parseDurationToSeconds, simulateVanaheimGraph } from '../simulateGraph'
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
})
