export type PinType =
  | 'exec'
  | 'boolean'
  | 'number'
  | 'string'
  | 'entity'
  | 'duration'
  | 'object'
  | 'any'

export type NodeCategory = 'trigger' | 'flow' | 'data' | 'variable' | 'action' | 'macro' | 'raw'

export type AutomationMode = 'single' | 'restart' | 'queued' | 'parallel'

export interface PinDefinition {
  id: string
  labelNb: string
  labelEn: string
  type: PinType
  direction: 'in' | 'out'
  required?: boolean
}

export interface VanaheimYamlOverride {
  enabled: boolean
  raw: string
}

export interface VanaheimNode {
  id: string
  type: string
  position: { x: number; y: number }
  label?: string
  config: Record<string, unknown>
  disabled?: boolean
  yamlOverride?: VanaheimYamlOverride
}

export interface VanaheimEdge {
  id: string
  source: string
  sourceHandle: string
  target: string
  targetHandle: string
  pinType: PinType
}

export interface VanaheimVariable {
  name: string
  type: Exclude<PinType, 'exec'>
  initialValue: string
}

export interface VanaheimMacro {
  id: string
  name: string
  description?: string
  inputs: PinDefinition[]
  outputs: PinDefinition[]
  nodes: VanaheimNode[]
  edges: VanaheimEdge[]
}

export interface VanaheimGraph {
  schemaVersion: 1
  id: string
  name: string
  description?: string
  enabled: boolean
  createdAt?: string
  updatedAt?: string
  automation: {
    alias: string
    description?: string
    mode: AutomationMode
    max?: number
  }
  nodes: VanaheimNode[]
  edges: VanaheimEdge[]
  variables: VanaheimVariable[]
  macros?: VanaheimMacro[]
}

export interface VanaheimGraphSummary {
  id: string
  name: string
  description: string
  enabled: boolean
  mode: AutomationMode
  nodeCount: number
  edgeCount: number
  revision: string
  updatedAt: string
}

export interface DiagnosticItem {
  severity: 'error' | 'warning' | 'info'
  code: string
  nodeId?: string
  edgeId?: string
  messageNb: string
  messageEn: string
}

export interface NodeYamlResult {
  nodeId: string
  section: 'trigger' | 'condition' | 'action' | 'variable' | 'macro' | 'raw'
  generatedYaml: string
  effectiveYaml: string
  isOverridden: boolean
  overrideError?: string
}

export interface SourceLineRange {
  startLine: number
  endLine: number
}

export interface CompiledGraphResult {
  yaml: string
  automationObject: Record<string, unknown>
  nodeYamlById: Record<string, NodeYamlResult>
  sourceMap: Record<string, SourceLineRange>
  /** Maps HA trace step paths (e.g. 'trigger/0', 'action/0/then/0') to Vanaheim node IDs */
  tracePathToNodeId: Record<string, string>
  diagnostics: DiagnosticItem[]
  hasErrors: boolean
}
