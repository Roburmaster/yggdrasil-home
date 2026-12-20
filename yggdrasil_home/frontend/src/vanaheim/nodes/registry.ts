import type {
  NodeCategory,
  PinDefinition,
  PinType,
  VanaheimGraph,
  VanaheimMacro,
  VanaheimNode,
  VanaheimVariable,
} from '../types/graph'

export interface NodePinContext {
  variables?: VanaheimVariable[]
  macros?: VanaheimMacro[]
  activeMacro?: VanaheimMacro | null
}

export interface NodeTypeDefinition {
  type: string
  category: NodeCategory
  titleNb: string
  titleEn: string
  subtitleNb: string
  subtitleEn: string
  /** Hide boundary nodes from main graph palette unless editing a macro */
  macroOnly?: boolean
  defaultConfig: () => Record<string, unknown>
  getPins: (config: Record<string, unknown>, ctx?: NodePinContext) => PinDefinition[]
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
  variable: {
    labelNb: 'Variabler & Hjelpere',
    labelEn: 'Variables & Helpers',
    headerBg: 'from-fuchsia-600/90 to-violet-700/80',
    border: 'border-fuchsia-500/45',
    badge: 'bg-fuchsia-500/20 text-fuchsia-200',
  },
  action: {
    labelNb: 'Handlinger',
    labelEn: 'Actions',
    headerBg: 'from-cyan-600/90 to-blue-700/80',
    border: 'border-cyan-500/45',
    badge: 'bg-cyan-500/20 text-cyan-200',
  },
  macro: {
    labelNb: 'Makroer / Undergrafer',
    labelEn: 'Macros / Subgraphs',
    headerBg: 'from-amber-600/90 to-orange-700/80',
    border: 'border-amber-400/50',
    badge: 'bg-amber-500/20 text-amber-200',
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

export interface SwitchCaseConfig {
  label: string
  matchValue: string
}

export function normalizeSwitchCases(raw: unknown): SwitchCaseConfig[] {
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw.slice(0, 6).map((item, idx) => {
      const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
      return {
        label: String(rec.label ?? `Case ${idx + 1}`),
        matchValue: String(rec.matchValue ?? ''),
      }
    })
  }
  return [
    { label: 'Case 1', matchValue: 'on' },
    { label: 'Case 2', matchValue: 'off' },
  ]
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
    defaultConfig: () => ({
      entity_id: '',
      attribute: '',
      above: '',
      below: '',
      forDuration: '',
      evalMode: 'crossing_and_start',
    }),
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
    defaultConfig: () => ({ at: '07:00' }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Kjør', labelEn: 'Exec', type: 'exec', direction: 'out' },
    ],
  },
  {
    type: 'trigger.schedule',
    category: 'trigger',
    titleNb: 'Tidsplan (Fra → Til)',
    titleEn: 'Schedule (Start → End)',
    subtitleNb: 'Start kl. X og slutt kl. Z (overlever HA-omstart)',
    subtitleEn: 'Start at X and end at Z (survives HA restarts)',
    defaultConfig: () => ({
      startAt: '19:00',
      endAt: '07:00',
      weekdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    }),
    getPins: () => [
      { id: 'start_out', labelNb: 'Ved start', labelEn: 'On Start', type: 'exec', direction: 'out' },
      { id: 'end_out', labelNb: 'Ved slutt', labelEn: 'On End', type: 'exec', direction: 'out' },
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
  {
    type: 'trigger.virtual_button',
    category: 'trigger',
    titleNb: 'Egen knapp',
    titleEn: 'Custom Button',
    subtitleNb: 'Lag din egen knapp (HA-hendelse eller input_button)',
    subtitleEn: 'Create your own custom button (HA event or input_button)',
    defaultConfig: () => ({
      buttonName: 'Min knapp',
      buttonId: 'custom_button_1',
      mode: 'event',
      entity_id: '',
    }),
    getPins: () => [
      { id: 'exec_out', labelNb: 'Ved trykk', labelEn: 'On Press', type: 'exec', direction: 'out' },
      { id: 'button_id', labelNb: 'Knapp-ID', labelEn: 'Button ID', type: 'string', direction: 'out' },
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
    type: 'flow.switch',
    category: 'flow',
    titleNb: 'Switch / Choose',
    titleEn: 'Switch / Choose',
    subtitleNb: 'Velger gren basert på flere verdier + standard',
    subtitleEn: 'Multi-way branch by matching values + default',
    defaultConfig: () => ({
      fallbackValue: '',
      cases: [
        { label: 'Case 1', matchValue: 'on' },
        { label: 'Case 2', matchValue: 'off' },
      ],
    }),
    getPins: (config) => {
      const cases = normalizeSwitchCases(config.cases)
      const pins: PinDefinition[] = [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
        { id: 'value', labelNb: 'Verdi', labelEn: 'Value', type: 'any', direction: 'in' },
      ]
      cases.forEach((c, idx) => {
        pins.push({
          id: `case_${idx}`,
          labelNb: c.label || `Case ${idx + 1}`,
          labelEn: c.label || `Case ${idx + 1}`,
          type: 'exec',
          direction: 'out',
        })
      })
      pins.push({ id: 'default_out', labelNb: 'Standard', labelEn: 'Default', type: 'exec', direction: 'out' })
      return pins
    },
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
  {
    type: 'flow.parallel',
    category: 'flow',
    titleNb: 'Parallell kjøring',
    titleEn: 'Parallel',
    subtitleNb: 'Kjører flere grener samtidig i HA',
    subtitleEn: 'Runs multiple branches concurrently in HA',
    defaultConfig: () => ({ branchCount: 2 }),
    getPins: (config) => {
      const rawCount = Number(config.branchCount ?? 2)
      const count = Number.isFinite(rawCount) ? Math.max(2, Math.min(4, Math.round(rawCount))) : 2
      const pins: PinDefinition[] = [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      ]
      for (let i = 0; i < count; i++) {
        pins.push({
          id: `branch_${i}`,
          labelNb: `Gren ${i + 1}`,
          labelEn: `Branch ${i + 1}`,
          type: 'exec',
          direction: 'out',
        })
      }
      pins.push({ id: 'after_out', labelNb: 'Etterpå', labelEn: 'After', type: 'exec', direction: 'out' })
      return pins
    },
  },
  {
    type: 'flow.repeat',
    category: 'flow',
    titleNb: 'Løkke (Repeat)',
    titleEn: 'Repeat Loop',
    subtitleNb: 'Gjenta antall ganger, mens/til betingelse, eller for hver',
    subtitleEn: 'Repeat count, while/until condition, or for-each items',
    defaultConfig: () => ({
      mode: 'count',
      count: 3,
      itemsJson: '["item_1", "item_2"]',
    }),
    getPins: (config) => {
      const mode = String(config.mode ?? 'count')
      const pins: PinDefinition[] = [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      ]
      if (mode === 'count') {
        pins.push({ id: 'count_in', labelNb: 'Antall', labelEn: 'Count', type: 'number', direction: 'in' })
      } else if (mode === 'while' || mode === 'until') {
        pins.push({
          id: 'condition',
          labelNb: 'Betingelse',
          labelEn: 'Condition',
          type: 'boolean',
          direction: 'in',
          required: true,
        })
      } else if (mode === 'for_each') {
        pins.push({ id: 'items_in', labelNb: 'Liste', labelEn: 'Items', type: 'any', direction: 'in' })
      }
      pins.push(
        { id: 'loop_body', labelNb: 'Løkke', labelEn: 'Loop Body', type: 'exec', direction: 'out' },
        { id: 'completed', labelNb: 'Ferdig', labelEn: 'Completed', type: 'exec', direction: 'out' },
        { id: 'index', labelNb: 'Indeks', labelEn: 'Index', type: 'number', direction: 'out' }
      )
      if (mode === 'for_each') {
        pins.push({ id: 'item', labelNb: 'Element', labelEn: 'Item', type: 'any', direction: 'out' })
      }
      return pins
    },
  },
  {
    type: 'flow.wait_for_trigger',
    category: 'flow',
    titleNb: 'Vent på hendelse / Timeout',
    titleEn: 'Wait for Trigger / Timeout',
    subtitleNb: 'Venter på tilstand eller mal med egen timeout-gren',
    subtitleEn: 'Waits for state or template with dedicated timeout branch',
    defaultConfig: () => ({
      waitKind: 'state',
      entity_id: '',
      to: 'off',
      forDuration: '',
      template: '',
      timeout: '00:05:00',
      continueOnTimeout: true,
    }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      { id: 'timeout_in', labelNb: 'Timeout', labelEn: 'Timeout', type: 'duration', direction: 'in' },
      { id: 'triggered_out', labelNb: 'Utløst', labelEn: 'Triggered', type: 'exec', direction: 'out' },
      { id: 'timeout_out', labelNb: 'Tidsavbrudd', labelEn: 'Timed Out', type: 'exec', direction: 'out' },
    ],
  },
  {
    type: 'flow.wait_until_time',
    category: 'flow',
    titleNb: 'Vent til klokkeslett',
    titleEn: 'Wait Until Time',
    subtitleNb: 'Pauser kjeden frem til et klokkeslett (Inn → Neste)',
    subtitleEn: 'Pauses flow until a specific clock time (In → Next)',
    defaultConfig: () => ({
      at: '21:00',
      timeout: '',
      continueOnTimeout: true,
    }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
      { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
    ],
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
    type: 'data.time_condition',
    category: 'data',
    titleNb: 'Er i tidsvindu?',
    titleEn: 'In Time Window?',
    subtitleNb: 'Sann når klokken er mellom Fra og Til (til If / Else)',
    subtitleEn: 'True when current time is between After and Before',
    defaultConfig: () => ({
      after: '19:00',
      before: '07:00',
      weekdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    }),
    getPins: () => [
      { id: 'result', labelNb: 'I tidsvindu', labelEn: 'In Window', type: 'boolean', direction: 'out' },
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

  // === VARIABLES & HA HELPERS ===
  {
    type: 'var.get',
    category: 'variable',
    titleNb: 'Hent variabel',
    titleEn: 'Get Variable',
    subtitleNb: 'Leser en graf-variabel definert i Blueprinten',
    subtitleEn: 'Reads a graph-scoped Blueprint variable',
    defaultConfig: () => ({ varName: '' }),
    getPins: (config, ctx) => {
      const name = String(config.varName ?? '').trim()
      const found = ctx?.variables?.find((v) => v.name === name)
      return [
        {
          id: 'value',
          labelNb: name || 'Verdi',
          labelEn: name || 'Value',
          type: found?.type ?? 'any',
          direction: 'out',
        },
      ]
    },
  },
  {
    type: 'var.set',
    category: 'variable',
    titleNb: 'Sett variabel',
    titleEn: 'Set Variable',
    subtitleNb: 'Oppdaterer en graf-variabel i kjøreflyten',
    subtitleEn: 'Assigns a graph variable in execution flow',
    defaultConfig: () => ({ varName: '', fallbackValue: '' }),
    getPins: (config, ctx) => {
      const name = String(config.varName ?? '').trim()
      const found = ctx?.variables?.find((v) => v.name === name)
      return [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
        { id: 'value', labelNb: 'Verdi', labelEn: 'Value', type: found?.type ?? 'any', direction: 'in' },
        { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
        { id: 'value_out', labelNb: name || 'Verdi', labelEn: name || 'Value', type: found?.type ?? 'any', direction: 'out' },
      ]
    },
  },
  {
    type: 'ha.helper_set',
    category: 'variable',
    titleNb: 'Oppdater HA-hjelper',
    titleEn: 'Set HA Helper',
    subtitleNb: 'Skriver til input_boolean, input_number, input_text m.fl.',
    subtitleEn: 'Updates input_boolean, input_number, input_text, etc.',
    defaultConfig: () => ({
      helperDomain: 'input_boolean',
      entity_id: '',
      value: 'on',
      continueOnError: false,
    }),
    getPins: (config) => {
      const domain = String(config.helperDomain ?? 'input_boolean')
      const valueType: PinType =
        domain === 'input_number' ? 'number' : domain === 'input_boolean' ? 'boolean' : 'string'
      return [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
        { id: 'entity_in', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'in' },
        { id: 'value_in', labelNb: 'Verdi', labelEn: 'Value', type: valueType, direction: 'in' },
        { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
      ]
    },
  },

  // === ACTIONS ===
  {
    type: 'action.call_service',
    category: 'action',
    titleNb: 'Kall HA-tjeneste',
    titleEn: 'Call HA Service',
    subtitleNb: 'Utfører en Home Assistant-handling (støtter feilhåndtering)',
    subtitleEn: 'Executes a Home Assistant action (with error handling)',
    defaultConfig: () => ({
      action: 'light.turn_on',
      entity_id: '',
      dataJson: '{}',
      continueOnError: false,
      responseVariable: '',
    }),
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
  {
    type: 'action.stop',
    category: 'action',
    titleNb: 'Stopp automasjon',
    titleEn: 'Stop Automation',
    subtitleNb: 'Avslutter kjøring rent eller med feilmelding',
    subtitleEn: 'Terminates run cleanly or flags an error',
    defaultConfig: () => ({ reason: 'Stopped by Blueprint', isError: false }),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
    ],
  },

  // === MACROS / SUBGRAPHS ===
  {
    type: 'macro.call',
    category: 'macro',
    titleNb: 'Kjør makro',
    titleEn: 'Call Macro',
    subtitleNb: 'Gjenbrukbar undergraf inlinet i HA-YAML',
    subtitleEn: 'Reusable subgraph inlined into HA YAML',
    defaultConfig: () => ({ macroId: '', paramValues: {} }),
    getPins: (config, ctx) => {
      const macro = ctx?.macros?.find((m) => m.id === String(config.macroId ?? ''))
      if (!macro) {
        return [
          { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
          { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
        ]
      }
      return [
        { id: 'exec_in', labelNb: 'Inn', labelEn: 'In', type: 'exec', direction: 'in' },
        ...macro.inputs.filter((p) => p.type !== 'exec').map((p) => ({ ...p, direction: 'in' as const })),
        { id: 'exec_out', labelNb: 'Neste', labelEn: 'Next', type: 'exec', direction: 'out' },
      ]
    },
  },
  {
    type: 'macro.input',
    category: 'macro',
    macroOnly: true,
    titleNb: 'Makro-inngang',
    titleEn: 'Macro Input',
    subtitleNb: 'Startpunkt og inn-parametere for undergrafen',
    subtitleEn: 'Entry point and input parameters for this subgraph',
    defaultConfig: () => ({}),
    getPins: (_config, ctx) => {
      const paramPins = (ctx?.activeMacro?.inputs ?? [])
        .filter((p) => p.type !== 'exec')
        .map((p) => ({ ...p, direction: 'out' as const }))
      return [
        { id: 'exec_out', labelNb: 'Start', labelEn: 'Start', type: 'exec', direction: 'out' },
        ...paramPins,
      ]
    },
  },
  {
    type: 'macro.output',
    category: 'macro',
    macroOnly: true,
    titleNb: 'Makro-utgang',
    titleEn: 'Macro Output',
    subtitleNb: 'Returnerer flyten til hovedgrafen',
    subtitleEn: 'Returns execution back to the caller graph',
    defaultConfig: () => ({}),
    getPins: () => [
      { id: 'exec_in', labelNb: 'Ferdig', labelEn: 'Done', type: 'exec', direction: 'in' },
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
      raw: 'action: persistent_notification.create\ndata:\n  title: "Blueprint"\n  message: "Hello from raw YAML"',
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

export function getNodePins(
  node: Pick<VanaheimNode, 'type' | 'config'>,
  ctx?: NodePinContext
): PinDefinition[] {
  const def = REGISTRY_MAP.get(node.type)
  return def ? def.getPins(node.config, ctx) : []
}

export function findPin(
  node: Pick<VanaheimNode, 'type' | 'config'>,
  pinId: string,
  ctx?: NodePinContext
): PinDefinition | undefined {
  return getNodePins(node, ctx).find((pin) => pin.id === pinId)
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

export function createNewMacro(name: string): VanaheimMacro {
  const id = `macro_${slugifyGraphId(name).slice(0, 32)}`
  return {
    id,
    name,
    description: '',
    inputs: [
      { id: 'target_entity', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'in' },
    ],
    outputs: [],
    nodes: [
      {
        id: 'm_in',
        type: 'macro.input',
        position: { x: 60, y: 120 },
        config: {},
      },
      {
        id: 'm_act',
        type: 'action.call_service',
        position: { x: 350, y: 120 },
        config: { action: 'light.turn_on', entity_id: '', dataJson: '{}', continueOnError: false, responseVariable: '' },
      },
      {
        id: 'm_out',
        type: 'macro.output',
        position: { x: 650, y: 120 },
        config: {},
      },
    ],
    edges: [
      { id: 'me_1', source: 'm_in', sourceHandle: 'exec_out', target: 'm_act', targetHandle: 'exec_in', pinType: 'exec' },
      { id: 'me_2', source: 'm_in', sourceHandle: 'target_entity', target: 'm_act', targetHandle: 'entity_in', pinType: 'entity' },
      { id: 'me_3', source: 'm_act', sourceHandle: 'exec_out', target: 'm_out', targetHandle: 'exec_in', pinType: 'exec' },
    ],
  }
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
        config: {
          action: 'light.turn_on',
          entity_id: 'light.demo_hallway',
          dataJson: '{"brightness_pct": 80}',
          continueOnError: false,
          responseVariable: '',
        },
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
    macros: [],
  }
}
