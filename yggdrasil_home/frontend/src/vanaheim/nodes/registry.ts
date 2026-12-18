import type {
  NodeCategory,
  PinDefinition,
  PinType,
  VanaheimGraph,
  VanaheimNode,
} from '../types/graph'

export interface NodeTypeDefinition {
  type: string
  category: NodeCategory
  titleNb: string
  titleEn: string
  subtitleNb: string
  subtitleEn: string
  defaultConfig: () => Record<string, unknown>
  getPins: (config: Record<string, unknown>) => PinDefinition[]
}

export const PIN_COLORS: Record<PinType, string> = {
  exec: '#f8fafc',
  boolean: '#f43f5e',
  number: '#10b981',
  string: '#d946ef',
  entity: '#22d3ee',
  duration: '#f59e0b',
  object: '#3b82f6',
  any: '#94a3b8',
}

export const CATEGORY_META: Record<
  NodeCategory,
  { labelNb: string; labelEn: string; headerBg: string; border: string; badge: string }
> = {
  trigger: {
    labelNb: 'Triggere',
    labelEn: 'Triggers',
    headerBg: 'from-rose-600/90 to-red-700/80',
    border: 'border-rose-500/45',
    badge: 'bg-rose-500/20 text-rose-200',
  },
  flow: {
    labelNb: 'Kontrollflyt',
    labelEn: 'Flow Control',
    headerBg: 'from-slate-600/90 to-indigo-700/80',
    border: 'border-indigo-400/45',
    badge: 'bg-indigo-500/20 text-indigo-200',
  },
  data: {
    labelNb: 'Data & Logikk',
    labelEn: 'Data & Logic',
    headerBg: 'from-emerald-600/90 to-teal-700/80',
    border: 'border-emerald-500/45',
    badge: 'bg-emerald-500/20 text-emerald-200',
  },
  action: {
    labelNb: 'Handlinger',
    labelEn: 'Actions',
    headerBg: 'from-cyan-600/90 to-blue-700/80',
    border: 'border-cyan-500/45',
    badge: 'bg-cyan-500/20 text-cyan-200',
  },
  raw: {
    labelNb: 'Rå YAML',
    labelEn: 'Raw YAML',
    headerBg: 'from-amber-600/90 to-purple-700/80',
    border: 'border-amber-500/45',
    badge: 'bg-amber-500/20 text-amber-200',
  },
}

export function arePinTypesCompatible(sourceType: PinType, targetType: PinType): boolean {
  if (sourceType === 'exec' || targetType === 'exec') {
    return sourceType === 'exec' && targetType === 'exec'
  }
  if (sourceType === targetType) return true
  if (sourceType === 'any' || targetType === 'any') return true
  if (targetType === 'string' && (sourceType === 'number' || sourceType === 'boolean' || sourceType === 'entity')) {
    return true
  }
  return false
}

export const NODE_REGISTRY: NodeTypeDefinition[] = [
  // === TRIGGERS ===
  {
    type: 'trigger.state',
    category: 'trigger',
    titleNb: 'Entitetstilstand',
    titleEn: 'Entity State',
    subtitleNb: 'Utløses når en entitet endrer tilstand',
    subtitleEn: 'Fires when an entity changes state',
    defaultConfig: () => ({ entity_id: '', from: '', to: 'on', forDuration: '' }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' },
      { id: 'new_state', labelNb: 'Ny tilstand', labelEn: 'New State', type: 'string', direction: 'out' },
      { id: 'entity_id', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'out' },
    ],
  },
  {
    type: 'trigger.numeric_state',
    category: 'trigger',
    titleNb: 'Numerisk grense',
    titleEn: 'Numeric Threshold',
    subtitleNb: 'Utløses over eller under en tallverdi',
    subtitleEn: 'Fires above or below a numeric value',
    defaultConfig: () => ({ entity_id: '', attribute: '', above: '', below: '', forDuration: '' }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' },
      { id: 'value', labelNb: 'Verdi', labelEn: 'Value', type: 'number', direction: 'out' },
    ],
  },
  {
    type: 'trigger.time',
    category: 'trigger',
    titleNb: 'Klokkeslett',
    titleEn: 'Time of Day',
    subtitleNb: 'Utløses på et fast tidspunkt',
    subtitleEn: 'Fires at a specific time of day',
    defaultConfig: () => ({ at: '07:00:00' }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' },
    ],
  },
  {
    type: 'trigger.event',
    category: 'trigger',
    titleNb: 'HA-hendelse',
    titleEn: 'HA Event',
    subtitleNb: 'Utløses av en Home Assistant-hendelse',
    subtitleEn: 'Fires on a Home Assistant event',
    defaultConfig: () => ({ event_type: '', event_data: '{}' }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' },
      { id: 'event_data', labelNb: 'Hendelsesdata', labelEn: 'Event Data', type: 'object', direction: 'out' },
    ],
  },

  // === FLOW CONTROL ===
  {
    type: 'flow.branch',
    category: 'flow',
    titleNb: 'Forgrening (If / Else)',
    titleEn: 'Branch (If / Else)',
    subtitleNb: 'Velger Sann eller Usann gren fra betingelse',
    subtitleEn: 'Routes True or False branch from a condition',
    defaultConfig: () => ({ fallbackCondition: true }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      { id: 'condition', labelNb: 'Betingelse', labelEn: 'Condition', type: 'boolean', direction: 'in', required: true },
      { id: 'true_out', labelNb: 'Sann', labelEn: 'True', type: 'exec', direction: 'out' },
      { id: 'false_out', labelNb: 'Usann', labelEn: 'False', type: 'exec', direction: 'out' },
    ],
  },
  {
    type: 'flow.sequence',
    category: 'flow',
    titleNb: 'Sekvens',
    titleEn: 'Sequence',
    subtitleNb: 'Kjører flere utganger i rekkefølge',
    subtitleEn: 'Executes multiple branches in order',
    defaultConfig: () => ({ stepCount: 2 }),
    getPins: (config) => {
      const rawCount = Number(config.stepCount ?? 2)
      const count = Number.isFinite(rawCount) ? Math.max(2, Math.min(5, Math.round(rawCount))) : 2
      const pins: PinDefinition[] = [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      ]
      for (let i = 0; i < count; i++) {
        pins.push({
          id: `then_${i}`,
          labelNb: `Steg ${i + 1}`,
          labelEn: `Then ${i}`,
          type: 'exec',
          direction: 'out',
        })
      }
      return pins
    },
  },

  // === PURE DATA / LOGIC ===
  {
    type: 'data.get_state',
    category: 'data',
    titleNb: 'Les entitet',
    titleEn: 'Get Entity State',
    subtitleNb: 'Henter tilstand eller attributt fra HA',
    subtitleEn: 'Reads entity state or attribute from HA',
    defaultConfig: () => ({ entity_id: '', attribute: '', asNumber: false }),
    getPins: (config) => [
      { id: 'entity_in', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'in' },
      {
        id: 'value',
        labelNb: config.asNumber ? 'Tallverdi' : 'Verdi',
        labelEn: config.asNumber ? 'Number' : 'Value',
        type: config.asNumber ? 'number' : 'any',
        direction: 'out',
      },
    ],
  },
  {
    type: 'data.compare',
    category: 'data',
    titleNb: 'Sammenlign',
    titleEn: 'Compare',
    subtitleNb: 'Sammenligner to verdier (==, !=, >, >=, <, <=)',
    subtitleEn: 'Compares two values (==, !=, >, >=, <, <=)',
    defaultConfig: () => ({ operator: '>', fallbackA: '', fallbackB: '0' }),
    getPins: () => [
      { id: 'a', labelNb: 'A', labelEn: 'A', type: 'any', direction: 'in' },
      { id: 'b', labelNb: 'B', labelEn: 'B', type: 'any', direction: 'in' },
      { id: 'result', labelNb: 'Resultat', labelEn: 'Result', type: 'boolean', direction: 'out' },
    ],
  },
  {
    type: 'data.logic',
    category: 'data',
    titleNb: 'Logikk (AND/OR/NOT)',
    titleEn: 'Logic (AND/OR/NOT)',
    subtitleNb: 'Kombinerer boolske betingelser',
    subtitleEn: 'Combines boolean conditions',
    defaultConfig: () => ({ operator: 'and' }),
    getPins: (config) => {
      const pins: PinDefinition[] = [
        { id: 'a', labelNb: 'A', labelEn: 'A', type: 'boolean', direction: 'in', required: true },
      ]
      if (config.operator !== 'not') {
        pins.push({ id: 'b', labelNb: 'B', labelEn: 'B', type: 'boolean', direction: 'in', required: true })
      }
      pins.push({ id: 'result', labelNb: 'Resultat', labelEn: 'Result', type: 'boolean', direction: 'out' })
      return pins
    },
  },
  {
    type: 'data.math',
    category: 'data',
    titleNb: 'Matematikk',
    titleEn: 'Math',
    subtitleNb: 'Beregning (+, -, *, /, avrund, min, maks)',
    subtitleEn: 'Arithmetic (+, -, *, /, round, min, max)',
    defaultConfig: () => ({ operator: 'add', fallbackA: '0', fallbackB: '1' }),
    getPins: () => [
      { id: 'a', labelNb: 'A', labelEn: 'A', type: 'number', direction: 'in' },
      { id: 'b', labelNb: 'B', labelEn: 'B', type: 'number', direction: 'in' },
      { id: 'result', labelNb: 'Resultat', labelEn: 'Result', type: 'number', direction: 'out' },
    ],
  },
  {
    type: 'data.constant',
    category: 'data',
    titleNb: 'Konstant',
    titleEn: 'Constant',
    subtitleNb: 'Fast tall-, tekst-, boolsk eller varighetsverdi',
    subtitleEn: 'Fixed number, string, boolean, entity, or duration',
    defaultConfig: () => ({ valueType: 'number', value: '0' }),
    getPins: (config) => {
      const vt = String(config.valueType ?? 'number')
      const pinType: PinType =
        vt === 'boolean' || vt === 'number' || vt === 'string' || vt === 'duration' || vt === 'entity'
          ? vt
          : 'any'
      return [{ id: 'value', labelNb: 'Verdi', labelEn: 'Value', type: pinType, direction: 'out' }]
    },
  },

  // === ACTIONS ===
  {
    type: 'action.call_service',
    category: 'action',
    titleNb: 'Kall HA-tjeneste',
    titleEn: 'Call HA Service',
    subtitleNb: 'Utfører en Home Assistant-handling',
    subtitleEn: 'Executes a Home Assistant action/service',
    defaultConfig: () => ({ action: 'light.turn_on', entity_id: '', dataJson: '{}' }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      { id: 'entity_in', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'in' },
      { id: 'data_in', labelNb: 'Data', labelEn: 'Data', type: 'object', direction: 'in' },
      { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
    ],
  },
  {
    type: 'action.delay',
    category: 'action',
    titleNb: 'Forsinkelse',
    titleEn: 'Delay',
    subtitleNb: 'Venter en gitt varighet før neste steg',
    subtitleEn: 'Waits a duration before continuing',
    defaultConfig: () => ({ duration: '00:00:30' }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      { id: 'duration_in', labelNb: 'Varighet', labelEn: 'Duration', type: 'duration', direction: 'in' },
      { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
    ],
  },

  // === RAW YAML ===
  {
    type: 'raw.yaml',
    category: 'raw',
    titleNb: 'Rå YAML-node',
    titleEn: 'Raw YAML Node',
    subtitleNb: 'Egendefinert HA-YAML for trigger, betingelse eller handling',
    subtitleEn: 'Custom HA YAML fragment for trigger, condition, or action',
    defaultConfig: () => ({
      role: 'action',
      raw: 'action: persistent_notification.create\ndata:\n  title: "Vanaheim"\n  message: "Hello from raw YAML"',
    }),
    getPins: (config) => {
      const role = String(config.role ?? 'action')
      if (role === 'trigger') {
        return [{ id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' }]
      }
      if (role === 'condition') {
        return [{ id: 'result', labelNb: 'Resultat', labelEn: 'Result', type: 'boolean', direction: 'out' }]
      }
      return [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
        { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
      ]
    },
  },
]

const REGISTRY_MAP = new Map<string, NodeTypeDefinition>(
  NODE_REGISTRY.map((def) => [def.type, def])
)

export function getNodeDefinition(type: string): NodeTypeDefinition | undefined {
  return REGISTRY_MAP.get(type)
}

export function getNodePins(node: Pick<VanaheimNode, 'type' | 'config'>): PinDefinition[] {
  const def = REGISTRY_MAP.get(node.type)
  return def ? def.getPins(node.config) : []
}

export function findPin(node: Pick<VanaheimNode, 'type' | 'config'>, pinId: string): PinDefinition | undefined {
  return getNodePins(node).find((pin) => pin.id === pinId)
}

export function createNodeInstance(type: string, position: { x: number; y: number }): VanaheimNode {
  const def = REGISTRY_MAP.get(type)
  const shortId = `${type.replace(/[^a-z0-9]/g, '_')}_${Math.random().toString(36).slice(2, 7)}`
  return {
    id: shortId,
    type,
    position: { x: Math.round(position.x), y: Math.round(position.y) },
    config: def ? def.defaultConfig() : {},
  }
}

export function slugifyGraphId(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  const suffix = Math.random().toString(36).slice(2, 6)
  return `${base || 'automation'}_${suffix}`
}

export function createStarterGraph(name: string, id?: string): VanaheimGraph {
  const graphId = id ?? slugifyGraphId(name)
  return {
    schemaVersion: 1,
    id: graphId,
    name,
    description: '',
    enabled: true,
    automation: {
      alias: name,
      description: '',
      mode: 'single',
    },
    nodes: [
      {
        id: 'trg_state_1',
        type: 'trigger.state',
        position: { x: 60, y: 120 },
        config: { entity_id: 'binary_sensor.demo_motion', from: '', to: 'on', forDuration: '' },
      },
      {
        id: 'data_state_1',
        type: 'data.get_state',
        position: { x: 60, y: 310 },
        config: { entity_id: 'sensor.demo_lux', attribute: '', asNumber: true },
      },
      {
        id: 'data_cmp_1',
        type: 'data.compare',
        position: { x: 350, y: 310 },
        config: { operator: '<', fallbackA: '', fallbackB: '50' },
      },
      {
        id: 'flow_branch_1',
        type: 'flow.branch',
        position: { x: 380, y: 120 },
        config: { fallbackCondition: true },
      },
      {
        id: 'act_light_1',
        type: 'action.call_service',
        position: { x: 700, y: 80 },
        config: { action: 'light.turn_on', entity_id: 'light.demo_hallway', dataJson: '{"brightness_pct": 80}' },
      },
    ],
    edges: [
      {
        id: 'e_trg_branch',
        source: 'trg_state_1',
        sourceHandle: 'exec_out',
        target: 'flow_branch_1',
        targetHandle: 'exec_in',
        pinType: 'exec',
      },
      {
        id: 'e_lux_cmp',
        source: 'data_state_1',
        sourceHandle: 'value',
        target: 'data_cmp_1',
        targetHandle: 'a',
        pinType: 'number',
      },
      {
        id: 'e_cmp_branch',
        source: 'data_cmp_1',
        sourceHandle: 'result',
        target: 'flow_branch_1',
        targetHandle: 'condition',
        pinType: 'boolean',
      },
      {
        id: 'e_branch_light',
        source: 'flow_branch_1',
        sourceHandle: 'true_out',
        target: 'act_light_1',
        targetHandle: 'exec_in',
        pinType: 'exec',
      },
    ],
    variables: [],
  }
}
