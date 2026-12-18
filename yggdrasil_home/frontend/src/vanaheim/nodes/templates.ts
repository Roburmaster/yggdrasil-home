import type { VanaheimGraph } from '../types/graph'
import { createStarterGraph, slugifyGraphId } from './registry'

export interface VanaheimTemplateMeta {
  id: 'motion_light' | 'peak_guard' | 'window_climate' | 'blank'
  nameNb: string
  nameEn: string
  descNb: string
  descEn: string
  build: (customName?: string) => VanaheimGraph
}

export const VANAHEIM_TEMPLATES: VanaheimTemplateMeta[] = [
  {
    id: 'motion_light',
    nameNb: 'Bevegelseslys med timeout',
    nameEn: 'Motion Light with Timeout',
    descNb: 'Tenner lys ved bevegelse i mørke, venter på opphør med tidsavbrudd, og slår av igjen.',
    descEn: 'Turns on light when dark on motion, waits for clear with timeout, then turns off.',
    build: (customName) => {
      const name = customName?.trim() || 'Motion Light'
      const base = createStarterGraph(name)
      base.automation.mode = 'restart'
      base.nodes.push(
        {
          id: 'wait_clear_1',
          type: 'flow.wait_for_trigger',
          position: { x: 1010, y: 80 },
          config: {
            waitKind: 'state',
            entity_id: 'binary_sensor.demo_motion',
            to: 'off',
            forDuration: '00:02:00',
            template: '',
            timeout: '00:15:00',
            continueOnTimeout: true,
          },
        },
        {
          id: 'act_light_off_1',
          type: 'action.call_service',
          position: { x: 1330, y: 80 },
          config: {
            action: 'light.turn_off',
            entity_id: 'light.demo_hallway',
            dataJson: '{}',
            continueOnError: true,
            responseVariable: '',
          },
        }
      )
      base.edges.push(
        {
          id: 'e_light_wait',
          source: 'act_light_1',
          sourceHandle: 'exec_out',
          target: 'wait_clear_1',
          targetHandle: 'exec_in',
          pinType: 'exec',
        },
        {
          id: 'e_wait_off',
          source: 'wait_clear_1',
          sourceHandle: 'triggered_out',
          target: 'act_light_off_1',
          targetHandle: 'exec_in',
          pinType: 'exec',
        },
        {
          id: 'e_timeout_off',
          source: 'wait_clear_1',
          sourceHandle: 'timeout_out',
          target: 'act_light_off_1',
          targetHandle: 'exec_in',
          pinType: 'exec',
        }
      )
      return base
    },
  },
  {
    id: 'peak_guard',
    nameNb: 'Effektgrense-vakt (generisk)',
    nameEn: 'Power Peak Guard (Generic)',
    descNb: 'Kutter varme ved høy timeprognose med variabel + HA-hjelper, og gjenoppretter ved ny klokketime.',
    descEn: 'Cuts heater on high hourly forecast using variables + HA helper, and restores at the next hour.',
    build: (customName) => {
      const name = customName?.trim() || 'Power Peak Guard'
      return {
        schemaVersion: 1,
        id: slugifyGraphId(name),
        name,
        description: 'Generic peak-shaving template using demo entities',
        enabled: true,
        automation: { alias: name, description: '', mode: 'single' },
        variables: [
          { name: 'safe_temp', type: 'number', initialValue: '10' },
          { name: 'comfort_temp', type: 'number', initialValue: '21' },
        ],
        macros: [],
        nodes: [
          {
            id: 'trg_high_power',
            type: 'trigger.numeric_state',
            position: { x: 40, y: 80 },
            label: 'High Forecast',
            config: { entity_id: 'sensor.demo_hourly_forecast', attribute: '', above: '4.6', below: '', forDuration: '00:02:00' },
          },
          {
            id: 'trg_new_hour',
            type: 'trigger.time',
            position: { x: 40, y: 280 },
            label: 'Restore Window',
            config: { at: '00:00:05' },
          },
          {
            id: 'hlp_cut_on',
            type: 'ha.helper_set',
            position: { x: 350, y: 80 },
            label: 'Mark Cut Active',
            config: { helperDomain: 'input_boolean', entity_id: 'input_boolean.demo_peak_cut', value: 'on', continueOnError: false },
          },
          {
            id: 'act_lower_heat',
            type: 'action.call_service',
            position: { x: 660, y: 80 },
            label: 'Lower Heater',
            config: {
              action: 'climate.set_temperature',
              entity_id: 'climate.demo_heater',
              dataJson: '{"temperature": 10}',
              continueOnError: true,
              responseVariable: '',
            },
          },
          {
            id: 'hlp_cut_off',
            type: 'ha.helper_set',
            position: { x: 350, y: 280 },
            label: 'Clear Cut Flag',
            config: { helperDomain: 'input_boolean', entity_id: 'input_boolean.demo_peak_cut', value: 'off', continueOnError: false },
          },
          {
            id: 'act_restore_heat',
            type: 'action.call_service',
            position: { x: 660, y: 280 },
            label: 'Restore Heater',
            config: {
              action: 'climate.set_temperature',
              entity_id: 'climate.demo_heater',
              dataJson: '{"temperature": 21}',
              continueOnError: true,
              responseVariable: '',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'trg_high_power', sourceHandle: 'exec_out', target: 'hlp_cut_on', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e2', source: 'hlp_cut_on', sourceHandle: 'exec_out', target: 'act_lower_heat', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e3', source: 'trg_new_hour', sourceHandle: 'exec_out', target: 'hlp_cut_off', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e4', source: 'hlp_cut_off', sourceHandle: 'exec_out', target: 'act_restore_heat', targetHandle: 'exec_in', pinType: 'exec' },
        ],
      }
    },
  },
  {
    id: 'window_climate',
    nameNb: 'Klima ved åpent vindu (Parallell)',
    nameEn: 'Open Window Climate Pause (Parallel)',
    descNb: 'Slår av varme og varsler parallelt når vinduet åpnes, og gjenoppretter når vinduet lukkes.',
    descEn: 'Pauses heating and notifies in parallel when a window opens, then restores on close.',
    build: (customName) => {
      const name = customName?.trim() || 'Open Window Climate'
      return {
        schemaVersion: 1,
        id: slugifyGraphId(name),
        name,
        description: 'Generic open-window climate automation',
        enabled: true,
        automation: { alias: name, description: '', mode: 'restart' },
        variables: [],
        macros: [],
        nodes: [
          {
            id: 'trg_win_open',
            type: 'trigger.state',
            position: { x: 40, y: 150 },
            config: { entity_id: 'binary_sensor.demo_window', from: 'off', to: 'on', forDuration: '00:01:00' },
          },
          {
            id: 'par_1',
            type: 'flow.parallel',
            position: { x: 330, y: 150 },
            config: { branchCount: 2 },
          },
          {
            id: 'act_hvac_off',
            type: 'action.call_service',
            position: { x: 640, y: 40 },
            config: {
              action: 'climate.set_hvac_mode',
              entity_id: 'climate.demo_room',
              dataJson: '{"hvac_mode": "off"}',
              continueOnError: true,
              responseVariable: '',
            },
          },
          {
            id: 'act_notify',
            type: 'raw.yaml',
            position: { x: 640, y: 240 },
            config: {
              role: 'action',
              raw: 'action: persistent_notification.create\ndata:\n  title: "Window Open"\n  message: "Heating paused while window is open."',
            },
          },
          {
            id: 'wait_win_closed',
            type: 'flow.wait_for_trigger',
            position: { x: 960, y: 150 },
            config: {
              waitKind: 'state',
              entity_id: 'binary_sensor.demo_window',
              to: 'off',
              forDuration: '',
              template: '',
              timeout: '02:00:00',
              continueOnTimeout: false,
            },
          },
          {
            id: 'act_hvac_heat',
            type: 'action.call_service',
            position: { x: 1280, y: 150 },
            config: {
              action: 'climate.set_hvac_mode',
              entity_id: 'climate.demo_room',
              dataJson: '{"hvac_mode": "heat"}',
              continueOnError: true,
              responseVariable: '',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'trg_win_open', sourceHandle: 'exec_out', target: 'par_1', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e2', source: 'par_1', sourceHandle: 'branch_0', target: 'act_hvac_off', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e3', source: 'par_1', sourceHandle: 'branch_1', target: 'act_notify', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e4', source: 'par_1', sourceHandle: 'after_out', target: 'wait_win_closed', targetHandle: 'exec_in', pinType: 'exec' },
          { id: 'e5', source: 'wait_win_closed', sourceHandle: 'triggered_out', target: 'act_hvac_heat', targetHandle: 'exec_in', pinType: 'exec' },
        ],
      }
    },
  },
  {
    id: 'blank',
    nameNb: 'Tom graf',
    nameEn: 'Blank Graph',
    descNb: 'Start med helt tomt Blueprint-kanvas.',
    descEn: 'Start with a completely blank Blueprint canvas.',
    build: (customName) => {
      const name = customName?.trim() || 'New Automation'
      return {
        schemaVersion: 1,
        id: slugifyGraphId(name),
        name,
        description: '',
        enabled: true,
        automation: { alias: name, description: '', mode: 'single' },
        nodes: [],
        edges: [],
        variables: [],
        macros: [],
      }
    },
  },
]
