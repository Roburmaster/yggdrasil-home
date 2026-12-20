import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type NodeTypes,
  type OnConnectEnd,
  type OnConnectStart,
  type OnEdgesChange,
  type OnNodesChange,
  useReactFlow,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  Code2,
  Download,
  FilePlus2,
  FolderOpen,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Power,
  Radio,
  Redo2,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  Variable,
  Workflow,
  X,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type {
  HAAutomationTraceDetail,
  HAAutomationTraceSummary,
  HAEntityState,
} from '../types/ha'
import { stringify } from 'yaml'
import { compileVanaheimGraph } from './compiler/compileToHaYaml'
import { BlueprintNode, type BlueprintFlowNode } from './components/BlueprintNode'
import { DebugTracePanel } from './components/DebugTracePanel'
import { DeployModal, normalizeAutomationForDiff } from './components/DeployModal'
import { FullYamlPanel } from './components/FullYamlPanel'
import { ImportYamlModal } from './components/ImportYamlModal'
import { NodeInspector } from './components/NodeInspector'
import { simulateVanaheimGraph, type SimulationResult } from './simulator/simulateGraph'
import {
  CATEGORY_META,
  NODE_REGISTRY,
  PIN_COLORS,
  arePinTypesCompatible,
  createNewMacro,
  createNodeInstance,
  findPin,
  getNodeDefinition,
  type NodePinContext,
} from './nodes/registry'
import {
  ENTITY_GROUPS,
  formatEntityLiveBadge,
  getEntityFriendlyName,
  getEntityGroup,
  getEntityPresets,
  type EntityGroupId,
  type EntityPresetAction,
} from './nodes/entityActions'
import { getPinDropSuggestions, type PinDropSuggestion } from './nodes/pinSuggestions'
import { VANAHEIM_TEMPLATES, type VanaheimTemplateMeta } from './nodes/templates'
import {
  VanaheimApiError,
  deleteVanaheimGraph,
  getDeployedAutomation,
  listVanaheimGraphs,
  loadVanaheimGraph,
  saveVanaheimGraph,
} from './services/vanaheimApi'
import type {
  NodeCategory,
  PinType,
  VanaheimEdge,
  VanaheimGraph,
  VanaheimGraphSummary,
  VanaheimMacro,
  VanaheimNode,
  VanaheimVariable,
} from './types/graph'

export interface VanaheimViewProps {
  states: Record<string, HAEntityState>
  haConnected?: boolean
  canDeploy?: boolean
  onCallService?: (domain: string, service: string, serviceData: Record<string, unknown>, targetEntityId: string) => Promise<void>
  fetchAutomationTraces?: (itemId?: string) => Promise<HAAutomationTraceSummary[]>
  fetchAutomationTraceDetail?: (itemId: string, runId: string) => Promise<HAAutomationTraceDetail | null>
}

const NODE_TYPES: NodeTypes = {
  blueprint: BlueprintNode,
}

const FIT_VIEW_OPTIONS = { padding: 0.25 }
const DELETE_KEY_CODES = ['Backspace', 'Delete']
const PRO_OPTIONS = { hideAttribution: true }

const CATEGORIES: NodeCategory[] = ['trigger', 'flow', 'data', 'variable', 'action', 'macro', 'raw']
const MAX_HISTORY = 40

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function VanaheimWorkspace({
  states,
  haConnected = false,
  canDeploy = false,
  onCallService,
  fetchAutomationTraces,
  fetchAutomationTraceDetail,
}: VanaheimViewProps) {
  const { lang, t } = useLanguage()
  const reactFlow = useReactFlow()
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null)

  const [summaries, setSummaries] = useState<VanaheimGraphSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [graph, setGraph] = useState<VanaheimGraph | null>(null)
  const [revision, setRevision] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<{ kind: 'conflict' | 'error'; text: string } | null>(null)

  const [activeMacroId, setActiveMacroId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredYamlNodeId, setHoveredYamlNodeId] = useState<string | null>(null)
  const [measuredById, setMeasuredById] = useState<Record<string, { width: number; height: number }>>({})
  const measuredRef = useRef<Record<string, { width: number; height: number }>>({})
  const [showSidebar, setShowSidebar] = useState(true)
  const [bottomDrawer, setBottomDrawer] = useState<'none' | 'yaml' | 'sim' | 'trace'>('yaml')
  const [showLiveValues, setShowLiveValues] = useState(true)
  const [sidebarTab, setSidebarTab] = useState<'entities' | 'nodes' | 'vars' | 'macros'>('entities')
  const [paletteQuery, setPaletteQuery] = useState('')
  const [entityQuery, setEntityQuery] = useState('')
  const [entityGroupFilter, setEntityGroupFilter] = useState<'all' | EntityGroupId>('all')

  // Entity drop/click action picker
  const [entityDropMenu, setEntityDropMenu] = useState<{
    entity: HAEntityState
    screenX: number
    screenY: number
    flowX: number
    flowY: number
  } | null>(null)

  // Context-aware Pin-Drop suggestion menu (drag any pin into empty space)
  const connectingStartRef = useRef<{
    nodeId: string
    handleId: string
    direction: 'in' | 'out'
    pinType: PinType
  } | null>(null)
  const [pinDropMenu, setPinDropMenu] = useState<{
    fromNodeId: string
    fromHandleId: string
    fromDirection: 'in' | 'out'
    fromPinType: PinType
    screenX: number
    screenY: number
    flowX: number
    flowY: number
    query: string
  } | null>(null)

  // Phase 3: Simulator & HA Trace state
  const [selectedTriggerId, setSelectedTriggerId] = useState('')
  const [entityOverrides, setEntityOverrides] = useState<Record<string, string>>({})
  const [waitOutcome, setWaitOutcome] = useState<'triggered' | 'timeout'>('triggered')
  const [simulateServiceError, setSimulateServiceError] = useState(false)
  const [simulation, setSimulation] = useState<SimulationResult | null>(null)
  const [activeStepIndex, setActiveStepIndex] = useState(-1)
  const [isPlaying, setIsPlaying] = useState(false)
  const [activeTraceDetail, setActiveTraceDetail] = useState<HAAutomationTraceDetail | null>(null)

  // New graph creator
  const [newGraphName, setNewGraphName] = useState('')
  const [newGraphTemplate, setNewGraphTemplate] = useState<VanaheimTemplateMeta['id']>('motion_light')
  const [creatingGraph, setCreatingGraph] = useState(false)
  const [deployModalOpen, setDeployModalOpen] = useState(false)
  const [deployedHaConfig, setDeployedHaConfig] = useState<Record<string, unknown> | null>(null)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [haActionBusy, setHaActionBusy] = useState(false)

  // New variable / macro inputs
  const [newVarName, setNewVarName] = useState('')
  const [newVarType, setNewVarType] = useState<VanaheimVariable['type']>('number')
  const [newVarInit, setNewVarInit] = useState('0')
  const [newMacroName, setNewMacroName] = useState('')
  const [newParamName, setNewParamName] = useState('')
  const [newParamType, setNewParamType] = useState<Exclude<PinType, 'exec'>>('entity')

  // Right-click canvas spawn menu
  const [contextMenu, setContextMenu] = useState<{
    screenX: number
    screenY: number
    flowX: number
    flowY: number
    query: string
  } | null>(null)

  const [undoStack, setUndoStack] = useState<VanaheimGraph[]>([])
  const [redoStack, setRedoStack] = useState<VanaheimGraph[]>([])

  const refreshSummariesAndInitial = useCallback(async (preferredId?: string) => {
    setLoadingList(true)
    setErrorBanner(null)
    try {
      const list = await listVanaheimGraphs()
      setSummaries(list)
      const targetId = preferredId ?? list[0]?.id
      if (targetId) {
        const loaded = await loadVanaheimGraph(targetId)
        setGraph({ ...loaded.graph, macros: loaded.graph.macros ?? [] })
        setRevision(loaded.revision)
        setDirty(false)
        setUndoStack([])
        setRedoStack([])
        setActiveMacroId(null)
        setSelectedNodeId(null)
      } else {
        setGraph(null)
        setRevision(null)
        setDirty(false)
        setActiveMacroId(null)
      }
    } catch (err) {
      const code = err instanceof VanaheimApiError ? err.code : 'unavailable'
      setErrorBanner({
        kind: 'error',
        text: code === 'unauthorized' ? t.vanaheimErrUnauthorized : t.vanaheimErrUnavailable,
      })
    } finally {
      setLoadingList(false)
    }
  }, [t.vanaheimErrUnauthorized, t.vanaheimErrUnavailable])

  useEffect(() => {
    void refreshSummariesAndInitial()
  }, [refreshSummariesAndInitial])

  const openGraphById = async (id: string) => {
    if (dirty && graph && graph.id !== id) {
      const ok = window.confirm(t.vanaheimUnsavedSwitchConfirm)
      if (!ok) return
    }
    setErrorBanner(null)
    try {
      const loaded = await loadVanaheimGraph(id)
      setGraph({ ...loaded.graph, macros: loaded.graph.macros ?? [] })
      setRevision(loaded.revision)
      setDirty(false)
      setUndoStack([])
      setRedoStack([])
      setActiveMacroId(null)
      setSelectedNodeId(null)
      window.setTimeout(() => void reactFlow.fitView({ padding: 0.2, duration: 250 }), 40)
    } catch {
      setErrorBanner({ kind: 'error', text: t.vanaheimErrUnavailable })
    }
  }

  const pushGraphChange = useCallback(
    (updater: (prev: VanaheimGraph) => VanaheimGraph, recordUndo = true) => {
      setGraph((prev) => {
        if (!prev) return prev
        const next = updater(prev)
        if (next === prev) return prev
        if (recordUndo) {
          setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), prev])
          setRedoStack([])
        }
        setDirty(true)
        return next
      })
    },
    []
  )

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0 || !graph) return stack
      const previous = stack[stack.length - 1]
      setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), graph])
      setGraph(previous)
      setDirty(true)
      return stack.slice(0, -1)
    })
  }, [graph])

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0 || !graph) return stack
      const next = stack[stack.length - 1]
      setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), graph])
      setGraph(next)
      setDirty(true)
      return stack.slice(0, -1)
    })
  }, [graph])

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!graph || saving) return false
    setSaving(true)
    setErrorBanner(null)
    try {
      const res = await saveVanaheimGraph(graph, revision)
      setRevision(res.revision)
      setDirty(false)
      setSaveMessage(t.vanaheimSaved)
      window.setTimeout(() => setSaveMessage(null), 1800)
      const list = await listVanaheimGraphs()
      setSummaries(list)
      return true
    } catch (err) {
      if (err instanceof VanaheimApiError && err.code === 'conflict') {
        setErrorBanner({ kind: 'conflict', text: t.vanaheimConflictMessage })
      } else {
        setErrorBanner({ kind: 'error', text: t.vanaheimErrSaveFailed })
      }
      return false
    } finally {
      setSaving(false)
    }
  }, [graph, revision, saving, t.vanaheimConflictMessage, t.vanaheimErrSaveFailed, t.vanaheimSaved])

  const deployedHaEntity = useMemo(() => {
    if (!graph) return null
    const expectedId = `vanaheim_${graph.id}`
    return (
      Object.values(states).find(
        (s) => s.entity_id.startsWith('automation.') && String(s.attributes?.id ?? '') === expectedId
      ) ?? null
    )
  }, [graph, states])

  useEffect(() => {
    if (!graph?.id || !canDeploy) {
      setDeployedHaConfig(null)
      return
    }
    let cancelled = false
    void getDeployedAutomation(graph.id)
      .then((info) => {
        if (!cancelled) setDeployedHaConfig(info.deployed ? info.config ?? null : null)
      })
      .catch(() => {
        if (!cancelled) setDeployedHaConfig(null)
      })
    return () => {
      cancelled = true
    }
  }, [graph?.id, canDeploy])

  const handleToggleDeployedHa = useCallback(
    async (entityId: string, enable: boolean) => {
      if (!onCallService) return
      setHaActionBusy(true)
      try {
        await onCallService('automation', enable ? 'turn_on' : 'turn_off', {}, entityId)
      } finally {
        setHaActionBusy(false)
      }
    },
    [onCallService]
  )

  const handleTriggerDeployedHa = useCallback(
    async (entityId: string) => {
      if (!onCallService) return
      setHaActionBusy(true)
      try {
        await onCallService('automation', 'trigger', {}, entityId)
      } finally {
        setHaActionBusy(false)
      }
    },
    [onCallService]
  )

  const handleImportGraph = useCallback(
    async (imported: VanaheimGraph) => {
      setErrorBanner(null)
      try {
        const res = await saveVanaheimGraph(imported, null)
        setGraph(imported)
        setRevision(res.revision)
        setDirty(false)
        setUndoStack([])
        setRedoStack([])
        setActiveMacroId(null)
        setSelectedNodeId(null)
        setSummaries(await listVanaheimGraphs())
        window.setTimeout(() => void reactFlow.fitView({ padding: 0.25, duration: 250 }), 60)
      } catch {
        setErrorBanner({ kind: 'error', text: t.vanaheimErrSaveFailed })
      }
    },
    [reactFlow, t.vanaheimErrSaveFailed]
  )

  const handleCreateFromTemplate = async (templateId: VanaheimTemplateMeta['id'], customName?: string) => {
    const tpl = VANAHEIM_TEMPLATES.find((item) => item.id === templateId) ?? VANAHEIM_TEMPLATES[0]
    const fresh = tpl.build(customName ?? newGraphName)
    setSaving(true)
    setErrorBanner(null)
    try {
      const res = await saveVanaheimGraph(fresh, null)
      setGraph({ ...fresh, updatedAt: res.updatedAt })
      setRevision(res.revision)
      setDirty(false)
      setUndoStack([])
      setRedoStack([])
      setActiveMacroId(null)
      setSelectedNodeId(null)
      setNewGraphName('')
      setCreatingGraph(false)
      const list = await listVanaheimGraphs()
      setSummaries(list)
      window.setTimeout(() => void reactFlow.fitView({ padding: 0.2, duration: 250 }), 40)
    } catch {
      setErrorBanner({ kind: 'error', text: t.vanaheimErrSaveFailed })
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteGraph = async () => {
    if (!graph || !revision) return
    setSaving(true)
    setErrorBanner(null)
    try {
      await deleteVanaheimGraph(graph.id, revision)
      await refreshSummariesAndInitial()
    } catch (err) {
      if (err instanceof VanaheimApiError && err.code === 'conflict') {
        setErrorBanner({ kind: 'conflict', text: t.vanaheimConflictMessage })
      } else {
        setErrorBanner({ kind: 'error', text: t.vanaheimErrUnavailable })
      }
    } finally {
      setSaving(false)
    }
  }

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inField =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void handleSave()
        return
      }
      if (inField) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault()
        handleRedo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleRedo, handleSave, handleUndo])

  const activeMacro: VanaheimMacro | null = useMemo(
    () => (graph && activeMacroId ? (graph.macros ?? []).find((m) => m.id === activeMacroId) ?? null : null),
    [activeMacroId, graph]
  )

  const pinCtx: NodePinContext = useMemo(
    () => ({
      variables: graph?.variables ?? [],
      macros: graph?.macros ?? [],
      activeMacro,
    }),
    [activeMacro, graph?.macros, graph?.variables]
  )

  // Active editing surface (main graph or active macro subgraph)
  const surfaceNodes = activeMacro ? activeMacro.nodes : graph?.nodes ?? []
  const surfaceEdges = activeMacro ? activeMacro.edges : graph?.edges ?? []

  const mutateActiveSurface = useCallback(
    (updater: (nodes: VanaheimNode[], edges: VanaheimEdge[]) => { nodes: VanaheimNode[]; edges: VanaheimEdge[] }, recordUndo = true) => {
      pushGraphChange((prev) => {
        if (activeMacroId) {
          const macros = (prev.macros ?? []).map((m) => {
            if (m.id !== activeMacroId) return m
            const next = updater(m.nodes, m.edges)
            return { ...m, nodes: next.nodes, edges: next.edges }
          })
          return { ...prev, macros }
        }
        const next = updater(prev.nodes, prev.edges)
        return { ...prev, nodes: next.nodes, edges: next.edges }
      }, recordUndo)
    },
    [activeMacroId, pushGraphChange]
  )

  // Live compilation of main graph (including inlined macros)
  const compiled = useMemo(() => (graph ? compileVanaheimGraph(graph) : null), [graph])

  const haOutOfSync = useMemo(() => {
    if (!graph || !compiled || !deployedHaConfig) return false
    try {
      const currentYaml = stringify(normalizeAutomationForDiff(deployedHaConfig), { indent: 2, lineWidth: 100 }).trim()
      const targetYaml = stringify(
        normalizeAutomationForDiff({ id: `vanaheim_${graph.id}`, ...compiled.automationObject }),
        { indent: 2, lineWidth: 100 }
      ).trim()
      return currentYaml !== targetYaml
    } catch {
      return false
    }
  }, [graph, compiled, deployedHaConfig])

  // Live per-node YAML preview when editing inside a macro subgraph
  const macroCompiled = useMemo(() => {
    if (!graph || !activeMacro) return null
    return compileVanaheimGraph({
      ...graph,
      nodes: activeMacro.nodes,
      edges: activeMacro.edges,
    })
  }, [activeMacro, graph])

  // Clear measured dimensions cache when switching graphs or macro subgraphs
  useEffect(() => {
    measuredRef.current = {}
    setMeasuredById({})
  }, [graph?.id, activeMacroId])

  // Clear simulation playback when graph ID changes
  useEffect(() => {
    setSimulation(null)
    setActiveStepIndex(-1)
    setIsPlaying(false)
    setActiveTraceDetail(null)
    setSelectedTriggerId('')
    setEntityOverrides({})
  }, [graph?.id])

  // Step-by-step playback timer for Dry-Run Simulator
  useEffect(() => {
    if (!isPlaying || !simulation || simulation.steps.length === 0) return
    const timer = window.setInterval(() => {
      setActiveStepIndex((prev) => {
        if (prev >= simulation.steps.length - 1) {
          setIsPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 650)
    return () => window.clearInterval(timer)
  }, [isPlaying, simulation])

  const handleRunSimulation = useCallback(() => {
    if (!graph) return
    const res = simulateVanaheimGraph(graph, {
      triggerNodeId: selectedTriggerId || undefined,
      states,
      entityOverrides,
      waitOutcome,
      simulateServiceError,
    })
    setActiveMacroId(null)
    setActiveTraceDetail(null)
    setSimulation(res)
    setActiveStepIndex(res.steps.length > 0 ? 0 : -1)
    setIsPlaying(res.steps.length > 1)
    setBottomDrawer('sim')
  }, [entityOverrides, graph, selectedTriggerId, simulateServiceError, states, waitOutcome])

  // Compute highlighted nodes/edges up to activeStepIndex (or from HA Trace)
  const simOverlay = useMemo(() => {
    const visitedNodes = new Set<string>()
    const visitedEdges = new Set<string>()
    let activeNodeId: string | null = null
    const errorNodes = new Set<string>()

    if (simulation && activeStepIndex >= 0) {
      const limit = Math.min(activeStepIndex, simulation.steps.length - 1)
      for (let i = 0; i <= limit; i++) {
        const st = simulation.steps[i]
        if (!st.nodeId.includes(':')) {
          visitedNodes.add(st.nodeId)
          if (st.status === 'error') errorNodes.add(st.nodeId)
          if (i === limit) activeNodeId = st.nodeId
        }
        if (st.incomingEdgeId) visitedEdges.add(st.incomingEdgeId)
      }
      // Include pure data nodes & wires evaluated for the graph once simulation starts
      for (const nid of simulation.visitedNodeIds) {
        const def = graph ? getNodeDefinition(graph.nodes.find((n) => n.id === nid)?.type ?? '') : undefined
        if (def?.category === 'data' || def?.category === 'variable') visitedNodes.add(nid)
      }
      for (const eid of simulation.visitedEdgeIds) {
        const edge = graph?.edges.find((e) => e.id === eid)
        if (edge && edge.pinType !== 'exec' && visitedNodes.has(edge.target)) {
          visitedEdges.add(eid)
        }
      }
    }
    return { visitedNodes, visitedEdges, activeNodeId, errorNodes }
  }, [activeStepIndex, graph, simulation])

  const traceOverlay = useMemo(() => {
    const map = new Map<string, 'hit' | 'error'>()
    if (!activeTraceDetail?.trace || !compiled) return map
    for (const [pathKey, stepList] of Object.entries(activeTraceDetail.trace)) {
      const nodeId = compiled.tracePathToNodeId[pathKey]
      if (!nodeId) continue
      const hasErr = Array.isArray(stepList) && stepList.some((s) => Boolean(s.error))
      map.set(nodeId, hasErr ? 'error' : 'hit')
    }
    return map
  }, [activeTraceDetail, compiled])

  const flowNodes: BlueprintFlowNode[] = useMemo(() => {
    if (!graph || !compiled) return []
    return surfaceNodes.map((node) => {
      let liveEntityBadge: string | undefined
      if (showLiveValues) {
        const eid = String(node.config.entity_id ?? '').trim()
        const st = eid ? states[eid] : undefined
        if (st) {
          const unit = String(st.attributes.unit_of_measurement ?? '').trim()
          liveEntityBadge = unit ? `${st.state} ${unit}` : st.state
        }
      }

      let simState: 'active' | 'visited' | 'error' | null = null
      let simBadge: string | undefined
      if (!activeMacro && simulation && activeStepIndex >= 0) {
        if (simOverlay.errorNodes.has(node.id)) simState = 'error'
        else if (simOverlay.activeNodeId === node.id) simState = 'active'
        else if (simOverlay.visitedNodes.has(node.id)) simState = 'visited'

        if (simState && simulation.nodeValuesById[node.id]) {
          const entries = Object.entries(simulation.nodeValuesById[node.id])
          if (entries.length > 0) {
            const [k, v] = entries[entries.length - 1]
            simBadge = `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`
          }
        }
      }

      const traceState = !activeMacro ? traceOverlay.get(node.id) ?? null : null
      const measured = measuredById[node.id] ?? measuredRef.current[node.id]
      const safeX = Number.isFinite(node.position.x) ? node.position.x : 200
      const safeY = Number.isFinite(node.position.y) ? node.position.y : 160

      return {
        id: node.id,
        type: 'blueprint',
        position: { x: safeX, y: safeY },
        selected: node.id === selectedNodeId,
        ...(measured ? { measured } : {}),
        data: {
          vanaheimNode: node,
          lang,
          pinCtx,
          diagnostics: activeMacro ? [] : compiled.diagnostics.filter((d) => d.nodeId === node.id),
          highlightedFromYaml: !activeMacro && hoveredYamlNodeId === node.id,
          isYamlOverridden: Boolean(node.yamlOverride?.enabled),
          liveEntityBadge,
          simState,
          simBadge,
          traceState,
        },
      }
    })
  }, [
    activeMacro,
    activeStepIndex,
    compiled,
    graph,
    hoveredYamlNodeId,
    lang,
    measuredById,
    pinCtx,
    selectedNodeId,
    showLiveValues,
    simOverlay,
    simulation,
    states,
    surfaceNodes,
    traceOverlay,
  ])

  const flowEdges: Edge[] = useMemo(() => {
    return surfaceEdges.map((edge) => {
      const isExec = edge.pinType === 'exec'
      const isSimActive = !activeMacro && simOverlay.visitedEdges.has(edge.id)
      const color = isSimActive && isExec ? '#34d399' : PIN_COLORS[edge.pinType] ?? '#94a3b8'
      return {
        id: edge.id,
        source: edge.source,
        sourceHandle: edge.sourceHandle,
        target: edge.target,
        targetHandle: edge.targetHandle,
        type: 'default',
        animated: isSimActive,
        style: {
          stroke: color,
          strokeWidth: isSimActive ? 3.5 : isExec ? 2.8 : 2.1,
          opacity: isSimActive ? 1 : isExec ? 0.92 : 0.82,
          filter: isSimActive ? 'drop-shadow(0 0 6px rgba(52,211,153,0.75))' : undefined,
        },
      }
    })
  }, [activeMacro, simOverlay.visitedEdges, surfaceEdges])

  const onNodesChange: OnNodesChange<BlueprintFlowNode> = useCallback(
    (changeset) => {
      if (!graph) return
      const changes = changeset.toArray()
      // Never delete macro.input / macro.output boundary nodes
      const hasStructural = changes.some((c) => {
        if (c.type !== 'remove') return false
        const target = surfaceNodes.find((n) => n.id === c.id)
        return target && target.type !== 'macro.input' && target.type !== 'macro.output'
      })
      const hasPosition = changes.some((c) => c.type === 'position')
      const hasPositionEnd = changes.some((c) => c.type === 'position' && c.dragging === false)

      // Persist measured node dimensions from ResizeObserver so React Flow v13
      // never resets `measured` to undefined (which sets visibility: hidden) on re-render
      let dimChanged = false
      const nextDims: Record<string, { width: number; height: number }> = {}
      for (const ch of changes) {
        if (ch.type === 'select' && ch.selected) setSelectedNodeId(ch.id)
        if (
          ch.type === 'dimensions' &&
          ch.dimensions &&
          Number.isFinite(ch.dimensions.width) &&
          Number.isFinite(ch.dimensions.height) &&
          ch.dimensions.width > 0 &&
          ch.dimensions.height > 0
        ) {
          const prev = measuredRef.current[ch.id]
          if (!prev || prev.width !== ch.dimensions.width || prev.height !== ch.dimensions.height) {
            const dim = { width: ch.dimensions.width, height: ch.dimensions.height }
            measuredRef.current[ch.id] = dim
            nextDims[ch.id] = dim
            dimChanged = true
          }
        }
      }
      if (dimChanged) {
        setMeasuredById((prev) => ({ ...prev, ...nextDims }))
      }

      if (hasStructural || hasPosition) {
        const nextFlowNodes = changeset.applyTo(flowNodes)
        const nextById = new Map(nextFlowNodes.map((n) => [n.id, n]))
        const remainingIds = new Set(nextFlowNodes.map((n) => n.id))
        // Keep macro boundary nodes protected
        for (const n of surfaceNodes) {
          if (n.type === 'macro.input' || n.type === 'macro.output') remainingIds.add(n.id)
        }
        if (hasStructural) {
          let removedAnyDim = false
          for (const id of Object.keys(measuredRef.current)) {
            if (!remainingIds.has(id)) {
              delete measuredRef.current[id]
              removedAnyDim = true
            }
          }
          if (removedAnyDim) {
            setMeasuredById({ ...measuredRef.current })
          }
        }

        mutateActiveSurface(
          (nodes, edges) => ({
            nodes: nodes
              .filter((n) => remainingIds.has(n.id))
              .map((n) => {
                const moved = nextById.get(n.id)
                if (!moved) return n
                const nextX = Number.isFinite(moved.position.x) ? Math.round(moved.position.x) : n.position.x
                const nextY = Number.isFinite(moved.position.y) ? Math.round(moved.position.y) : n.position.y
                return { ...n, position: { x: nextX, y: nextY } }
              }),
            edges: edges.filter((e) => remainingIds.has(e.source) && remainingIds.has(e.target)),
          }),
          hasStructural || hasPositionEnd
        )
        if (selectedNodeId && !remainingIds.has(selectedNodeId)) setSelectedNodeId(null)
      }
    },
    [flowNodes, graph, mutateActiveSurface, selectedNodeId, surfaceNodes]
  )

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changeset) => {
      if (!graph) return
      const hasRemove = changeset.toArray().some((c) => c.type === 'remove')
      if (!hasRemove) return
      const nextFlowEdges = changeset.applyTo(flowEdges)
      const keepIds = new Set(nextFlowEdges.map((e) => e.id))
      mutateActiveSurface((nodes, edges) => ({ nodes, edges: edges.filter((e) => keepIds.has(e.id)) }), true)
    },
    [flowEdges, graph, mutateActiveSurface]
  )

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      if (!graph) return false
      if (!connection.source || !connection.target || !connection.sourceHandle || !connection.targetHandle) {
        return false
      }
      if (connection.source === connection.target) return false
      const srcNode = surfaceNodes.find((n) => n.id === connection.source)
      const dstNode = surfaceNodes.find((n) => n.id === connection.target)
      if (!srcNode || !dstNode) return false
      const srcPin = findPin(srcNode, connection.sourceHandle, pinCtx)
      const dstPin = findPin(dstNode, connection.targetHandle, pinCtx)
      if (!srcPin || !dstPin) return false
      if (srcPin.direction !== 'out' || dstPin.direction !== 'in') return false
      return arePinTypesCompatible(srcPin.type, dstPin.type)
    },
    [graph, pinCtx, surfaceNodes]
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!graph || !isValidConnection(connection)) return
      const srcNode = surfaceNodes.find((n) => n.id === connection.source)
      const srcPin =
        srcNode && connection.sourceHandle ? findPin(srcNode, connection.sourceHandle, pinCtx) : undefined
      const pinType: PinType = srcPin?.type ?? 'any'

      const newEdge: VanaheimEdge = {
        id: `e_${connection.source}_${connection.sourceHandle}_${connection.target}_${connection.targetHandle}_${Date.now().toString(36)}`,
        source: connection.source!,
        sourceHandle: connection.sourceHandle!,
        target: connection.target!,
        targetHandle: connection.targetHandle!,
        pinType,
      }

      mutateActiveSurface((nodes, edges) => {
        const filtered = edges.filter((e) => {
          if (pinType === 'exec' && e.source === newEdge.source && e.sourceHandle === newEdge.sourceHandle) {
            return false
          }
          if (pinType !== 'exec' && e.target === newEdge.target && e.targetHandle === newEdge.targetHandle) {
            return false
          }
          return true
        })
        return { nodes, edges: [...filtered, newEdge] }
      }, true)
    },
    [graph, isValidConnection, mutateActiveSurface, pinCtx, surfaceNodes]
  )

  const spawnNode = useCallback(
    (type: string, position?: { x: number; y: number }, configPatch?: Record<string, unknown>) => {
      if (!graph) return
      const rawPos =
        position ??
        (() => {
          const rect = canvasWrapperRef.current?.getBoundingClientRect()
          if (rect) {
            return reactFlow.screenToFlowPosition({
              x: rect.left + rect.width * 0.45 + (Math.random() * 60 - 30),
              y: rect.top + rect.height * 0.4 + (Math.random() * 60 - 30),
            })
          }
          return { x: 240, y: 180 }
        })()
      const pos = {
        x: Number.isFinite(rawPos.x) ? Math.round(rawPos.x) : 240,
        y: Number.isFinite(rawPos.y) ? Math.round(rawPos.y) : 180,
      }
      const created = createNodeInstance(type, pos)
      if (configPatch) created.config = { ...created.config, ...configPatch }
      mutateActiveSurface((nodes, edges) => ({ nodes: [...nodes, created], edges }), true)
      setSelectedNodeId(created.id)
      setContextMenu(null)
    },
    [graph, mutateActiveSurface, reactFlow]
  )

  const spawnPreparedNode = useCallback(
    (
      created: VanaheimNode,
      autoConnect?: {
        fromNodeId: string
        fromHandleId: string
        fromDirection: 'in' | 'out'
        toHandleId: string
        pinType: PinType
      }
    ) => {
      if (!graph) return
      const safeNode: VanaheimNode = {
        ...created,
        position: {
          x: Number.isFinite(created.position.x) ? Math.round(created.position.x) : 240,
          y: Number.isFinite(created.position.y) ? Math.round(created.position.y) : 180,
        },
      }
      mutateActiveSurface((nodes, edges) => {
        let nextEdges = edges
        if (autoConnect) {
          const source = autoConnect.fromDirection === 'out' ? autoConnect.fromNodeId : safeNode.id
          const sourceHandle = autoConnect.fromDirection === 'out' ? autoConnect.fromHandleId : autoConnect.toHandleId
          const target = autoConnect.fromDirection === 'out' ? safeNode.id : autoConnect.fromNodeId
          const targetHandle = autoConnect.fromDirection === 'out' ? autoConnect.toHandleId : autoConnect.fromHandleId
          const pinType = autoConnect.pinType
          const newEdge: VanaheimEdge = {
            id: `e_${source}_${sourceHandle}_${target}_${targetHandle}_${Date.now().toString(36)}`,
            source,
            sourceHandle,
            target,
            targetHandle,
            pinType,
          }
          nextEdges = edges.filter((e) => {
            if (pinType === 'exec' && e.source === source && e.sourceHandle === sourceHandle) return false
            if (pinType !== 'exec' && e.target === target && e.targetHandle === targetHandle) return false
            return true
          })
          nextEdges = [...nextEdges, newEdge]
        }
        return { nodes: [...nodes, safeNode], edges: nextEdges }
      }, true)
      setSelectedNodeId(safeNode.id)
      setEntityDropMenu(null)
      setPinDropMenu(null)
      setContextMenu(null)
    },
    [graph, mutateActiveSurface]
  )

  const onConnectStart: OnConnectStart = useCallback(
    (_event, params) => {
      if (!params.nodeId || !params.handleId || !params.handleType) {
        connectingStartRef.current = null
        return
      }
      const node = surfaceNodes.find((n) => n.id === params.nodeId)
      const pin = node ? findPin(node, params.handleId, pinCtx) : undefined
      if (!pin) {
        connectingStartRef.current = null
        return
      }
      connectingStartRef.current = {
        nodeId: params.nodeId,
        handleId: params.handleId,
        direction: params.handleType === 'source' ? 'out' : 'in',
        pinType: pin.type,
      }
    },
    [pinCtx, surfaceNodes]
  )

  const onConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      const start = connectingStartRef.current
      connectingStartRef.current = null
      if (!start || connectionState.isValid) return
      const rect = canvasWrapperRef.current?.getBoundingClientRect()
      if (!rect) return
      const touch = 'changedTouches' in event ? event.changedTouches[0] : null
      const clientX = touch ? touch.clientX : 'clientX' in event ? event.clientX : rect.left + rect.width * 0.5
      const clientY = touch ? touch.clientY : 'clientY' in event ? event.clientY : rect.top + rect.height * 0.5
      const flowPos = reactFlow.screenToFlowPosition({ x: clientX, y: clientY })
      setContextMenu(null)
      setEntityDropMenu(null)
      setPinDropMenu({
        fromNodeId: start.nodeId,
        fromHandleId: start.handleId,
        fromDirection: start.direction,
        fromPinType: start.pinType,
        screenX: Math.max(8, Math.min(clientX - rect.left, rect.width - 295)),
        screenY: Math.max(8, Math.min(clientY - rect.top, rect.height - 320)),
        flowX: flowPos.x,
        flowY: flowPos.y,
        query: '',
      })
    },
    [reactFlow]
  )

  const openEntityPicker = useCallback(
    (entity: HAEntityState, clientPos?: { x: number; y: number }) => {
      const rect = canvasWrapperRef.current?.getBoundingClientRect()
      const cx = clientPos?.x ?? (rect ? rect.left + rect.width * 0.45 : 320)
      const cy = clientPos?.y ?? (rect ? rect.top + rect.height * 0.35 : 220)
      const flowPos = reactFlow.screenToFlowPosition({ x: cx, y: cy })
      setContextMenu(null)
      setPinDropMenu(null)
      setEntityDropMenu({
        entity,
        screenX: rect ? Math.max(8, Math.min(cx - rect.left, rect.width - 285)) : 40,
        screenY: rect ? Math.max(8, Math.min(cy - rect.top, rect.height - 300)) : 40,
        flowX: flowPos.x,
        flowY: flowPos.y,
      })
    },
    [reactFlow]
  )

  const filteredEntities = useMemo(() => {
    const q = entityQuery.trim().toLowerCase()
    return Object.values(states)
      .filter((e) => {
        if (entityGroupFilter !== 'all' && getEntityGroup(e.entity_id) !== entityGroupFilter) return false
        if (!q) return true
        const hay = `${e.entity_id} ${getEntityFriendlyName(e)} ${e.state}`.toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => getEntityFriendlyName(a).localeCompare(getEntityFriendlyName(b)))
  }, [entityGroupFilter, entityQuery, states])

  const pinDropSuggestions = useMemo(() => {
    if (!pinDropMenu) return []
    const all = getPinDropSuggestions({
      fromDirection: pinDropMenu.fromDirection,
      fromPinType: pinDropMenu.fromPinType,
      isMacroCanvas: Boolean(activeMacro),
      pinCtx,
      states,
    })
    const q = pinDropMenu.query.trim().toLowerCase()
    if (!q) return all
    return all.filter((s) =>
      `${s.titleNb} ${s.titleEn} ${s.subtitleNb} ${s.subtitleEn}`.toLowerCase().includes(q)
    )
  }, [activeMacro, pinCtx, pinDropMenu, states])

  const pickEntityPreset = useCallback(
    (preset: EntityPresetAction) => {
      if (!entityDropMenu) return
      const created = preset.buildNode(entityDropMenu.entity, {
        x: entityDropMenu.flowX,
        y: entityDropMenu.flowY,
      })
      spawnPreparedNode(created)
    },
    [entityDropMenu, spawnPreparedNode]
  )

  const pickPinSuggestion = useCallback(
    (suggestion: PinDropSuggestion) => {
      if (!pinDropMenu) return
      const created = suggestion.createNode({
        x: pinDropMenu.fromDirection === 'in' ? pinDropMenu.flowX - 240 : pinDropMenu.flowX,
        y: pinDropMenu.flowY - 30,
      })
      spawnPreparedNode(created, {
        fromNodeId: pinDropMenu.fromNodeId,
        fromHandleId: pinDropMenu.fromHandleId,
        fromDirection: pinDropMenu.fromDirection,
        toHandleId: suggestion.connectHandleId,
        pinType: pinDropMenu.fromPinType === 'exec' ? 'exec' : suggestion.pinType,
      })
    },
    [pinDropMenu, spawnPreparedNode]
  )

  const updateNode = useCallback(
    (nodeId: string, updater: (node: VanaheimNode) => VanaheimNode) => {
      mutateActiveSurface(
        (nodes, edges) => ({
          nodes: nodes.map((n) => (n.id === nodeId ? updater(n) : n)),
          edges,
        }),
        true
      )
    },
    [mutateActiveSurface]
  )

  const deleteNode = useCallback(
    (nodeId: string) => {
      const target = surfaceNodes.find((n) => n.id === nodeId)
      if (target && (target.type === 'macro.input' || target.type === 'macro.output')) return
      mutateActiveSurface(
        (nodes, edges) => ({
          nodes: nodes.filter((n) => n.id !== nodeId),
          edges: edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        }),
        true
      )
      setSelectedNodeId((cur) => (cur === nodeId ? null : cur))
    },
    [mutateActiveSurface, surfaceNodes]
  )

  const focusNode = useCallback(
    (nodeId: string) => {
      setActiveMacroId(null)
      setSelectedNodeId(nodeId)
      const target = graph?.nodes.find((n) => n.id === nodeId)
      if (target) {
        window.setTimeout(() => {
          void reactFlow.setCenter(target.position.x + 120, target.position.y + 60, { zoom: 1, duration: 250 })
        }, 30)
      }
    },
    [graph, reactFlow]
  )

  const addVariable = () => {
    const clean = newVarName.trim().replace(/[^a-zA-Z0-9_]/g, '_')
    if (!clean || !graph) return
    if (graph.variables.some((v) => v.name === clean)) return
    pushGraphChange(
      (prev) => ({
        ...prev,
        variables: [...prev.variables, { name: clean, type: newVarType, initialValue: newVarInit }],
      }),
      true
    )
    setNewVarName('')
  }

  const removeVariable = (name: string) => {
    pushGraphChange(
      (prev) => ({ ...prev, variables: prev.variables.filter((v) => v.name !== name) }),
      true
    )
  }

  const addMacro = () => {
    const name = newMacroName.trim() || `Macro ${(graph?.macros?.length ?? 0) + 1}`
    const created = createNewMacro(name)
    pushGraphChange((prev) => ({ ...prev, macros: [...(prev.macros ?? []), created] }), true)
    setNewMacroName('')
    setActiveMacroId(created.id)
    setSelectedNodeId(null)
    window.setTimeout(() => void reactFlow.fitView({ padding: 0.25, duration: 220 }), 40)
  }

  const deleteMacro = (macroId: string) => {
    pushGraphChange(
      (prev) => ({
        ...prev,
        macros: (prev.macros ?? []).filter((m) => m.id !== macroId),
      }),
      true
    )
    if (activeMacroId === macroId) {
      setActiveMacroId(null)
      setSelectedNodeId(null)
    }
  }

  const addActiveMacroInputParam = () => {
    if (!activeMacro) return
    const id = newParamName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
    if (!id || activeMacro.inputs.some((p) => p.id === id)) return
    pushGraphChange(
      (prev) => ({
        ...prev,
        macros: (prev.macros ?? []).map((m) =>
          m.id === activeMacro.id
            ? {
                ...m,
                inputs: [
                  ...m.inputs,
                  { id, labelNb: id, labelEn: id, type: newParamType, direction: 'in' as const },
                ],
              }
            : m
        ),
      }),
      true
    )
    setNewParamName('')
  }

  const removeActiveMacroInputParam = (pinId: string) => {
    if (!activeMacro) return
    pushGraphChange(
      (prev) => ({
        ...prev,
        macros: (prev.macros ?? []).map((m) =>
          m.id === activeMacro.id
            ? {
                ...m,
                inputs: m.inputs.filter((p) => p.id !== pinId),
                edges: m.edges.filter((e) => !(e.source === 'm_in' && e.sourceHandle === pinId)),
              }
            : m
        ),
      }),
      true
    )
  }

  const selectedNode = useMemo(
    () => (selectedNodeId ? surfaceNodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [selectedNodeId, surfaceNodes]
  )

  const availableRegistry = useMemo(
    () =>
      NODE_REGISTRY.filter((def) => {
        if (def.macroOnly) return false
        if (activeMacro && def.category === 'trigger') return false
        return true
      }),
    [activeMacro]
  )

  const filteredRegistry = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase()
    if (!q) return availableRegistry
    return availableRegistry.filter((def) => {
      const hay = `${def.type} ${def.titleNb} ${def.titleEn} ${def.subtitleNb} ${def.subtitleEn}`.toLowerCase()
      return hay.includes(q)
    })
  }, [availableRegistry, paletteQuery])

  const contextMenuMatches = useMemo(() => {
    if (!contextMenu) return []
    const q = contextMenu.query.trim().toLowerCase()
    if (!q) return availableRegistry
    return availableRegistry.filter((def) =>
      `${def.type} ${def.titleNb} ${def.titleEn}`.toLowerCase().includes(q)
    )
  }, [availableRegistry, contextMenu])

  const errorCount = compiled ? compiled.diagnostics.filter((d) => d.severity === 'error').length : 0

  return (
    <div className="glass-card rounded-2xl overflow-hidden flex flex-col border border-slate-800/90 min-h-[760px] h-[calc(100vh-190px)]">
      {/* Top IDE Toolbar */}
      <div className="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white cursor-pointer"
            title={t.vanaheimToggleLibrary}
          >
            {showSidebar ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-2 pr-1">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-violet-500/30 to-cyan-500/30 border border-violet-400/40 flex items-center justify-center">
              <Workflow className="w-4 h-4 text-violet-300" />
            </div>
            <div>
              <div className="text-xs font-bold text-white leading-tight">{t.navVanaheim}</div>
              <div className="text-[10px] text-slate-400 leading-tight">{t.vanaheimSubtitle}</div>
            </div>
          </div>

          {summaries.length > 0 && (
            <select
              value={graph?.id ?? ''}
              onChange={(e) => {
                if (e.target.value) void openGraphById(e.target.value)
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-xs text-slate-100 font-medium focus:outline-none focus:border-cyan-500"
            >
              {summaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.nodeCount})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setCreatingGraph((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-violet-500/15 border border-violet-500/35 hover:bg-violet-500/25 text-violet-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>{t.vanaheimNewGraph}</span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 hover:border-cyan-500/50 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>{t.vanaheim.importBtn}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {graph && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Ctrl+Z)"
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Y)"
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void reactFlow.fitView({ padding: 0.2, duration: 250 })}
                title={t.vanaheimFitView}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowLiveValues((v) => !v)}
                title={t.vanaheimLiveValuesHint}
                className={`px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  showLiveValues
                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                    : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Live</span>
              </button>

              <button
                type="button"
                onClick={() => setBottomDrawer((d) => (d === 'sim' ? 'none' : 'sim'))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  bottomDrawer === 'sim'
                    ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200'
                    : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>{t.vanaheimSimShort}</span>
              </button>

              <button
                type="button"
                onClick={() => setBottomDrawer((d) => (d === 'trace' ? 'none' : 'trace'))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  bottomDrawer === 'trace'
                    ? 'bg-violet-500/20 border-violet-400/55 text-violet-200'
                    : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Trace</span>
              </button>

              <button
                type="button"
                onClick={() => setBottomDrawer((d) => (d === 'yaml' ? 'none' : 'yaml'))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  bottomDrawer === 'yaml'
                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                    : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>YAML</span>
                {errorCount > 0 ? (
                  <span className="px-1.5 rounded-full bg-rose-500/25 text-rose-200 text-[10px] tabular-nums">
                    {errorCount}
                  </span>
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || (!dirty && revision !== null)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer disabled:cursor-not-allowed ${
                  dirty
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/30'
                    : 'bg-slate-900 border-slate-700/80 text-slate-400'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving ? t.vanaheimSaving : saveMessage ?? (dirty ? t.vanaheimSaveChanges : t.vanaheimSaved)}
                </span>
              </button>

              {deployedHaEntity && (
                <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-1.5 py-1">
                  <button
                    type="button"
                    disabled={haActionBusy || !onCallService}
                    onClick={() => void handleToggleDeployedHa(deployedHaEntity.entity_id, deployedHaEntity.state !== 'on')}
                    title={deployedHaEntity.state === 'on' ? t.vanaheim.deployTurnOffHa : t.vanaheim.deployTurnOnHa}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                      deployedHaEntity.state === 'on'
                        ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                    <span>{deployedHaEntity.state === 'on' ? t.vanaheim.deployActivePill : t.vanaheim.deployOffPill}</span>
                  </button>
                  {onCallService && (
                    <button
                      type="button"
                      disabled={haActionBusy}
                      onClick={() => void handleTriggerDeployedHa(deployedHaEntity.entity_id)}
                      title={t.vanaheim.deployTriggerNow}
                      className="p-1 rounded-md text-cyan-300 hover:bg-cyan-500/20 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setDeployModalOpen(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  haOutOfSync
                    ? 'bg-amber-500/25 border-amber-400 text-amber-100 hover:bg-amber-500/35'
                    : 'bg-emerald-500/20 border-emerald-400/55 text-emerald-100 hover:bg-emerald-500/30'
                }`}
              >
                <Rocket className={`w-3.5 h-3.5 ${haOutOfSync ? 'text-amber-300' : 'text-emerald-300'}`} />
                <span>
                  {haOutOfSync
                    ? t.vanaheim.deployOutOfSyncShort
                    : deployedHaEntity
                      ? t.vanaheim.deployUpdateShort
                      : t.vanaheim.deployBtn}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {haOutOfSync && (
        <div className="px-4 py-2 bg-amber-950/60 border-b border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{t.vanaheim.deployOutOfSyncBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeployModalOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>{t.vanaheim.deployOutOfSyncAction}</span>
          </button>
        </div>
      )}

      {/* Inline New Graph Creator with Template Library */}
      {creatingGraph && (
        <div className="px-4 py-2.5 bg-violet-950/35 border-b border-violet-500/30 flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newGraphName}
            onChange={(e) => setNewGraphName(e.target.value)}
            placeholder={t.vanaheimNewGraphPlaceholder}
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-violet-400"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateFromTemplate(newGraphTemplate)
            }}
          />
          <select
            value={newGraphTemplate}
            onChange={(e) => setNewGraphTemplate(e.target.value as VanaheimTemplateMeta['id'])}
            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100"
          >
            {VANAHEIM_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {lang === 'nb' ? tpl.nameNb : tpl.nameEn}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleCreateFromTemplate(newGraphTemplate)}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.vanaheimCreateFromTemplate}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreatingGraph(false)}
            className="px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            {t.cancel}
          </button>
        </div>
      )}

      {/* Active Macro Subgraph Editing Banner */}
      {activeMacro && (
        <div className="px-4 py-2 bg-amber-950/45 border-b border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveMacroId(null)
                setSelectedNodeId(null)
                window.setTimeout(() => void reactFlow.fitView({ padding: 0.25, duration: 220 }), 40)
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-900 border border-amber-400/50 text-amber-200 hover:bg-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.vanaheimBackToMainGraph}</span>
            </button>
            <span className="font-semibold text-amber-100 flex items-center gap-1.5">
              <Boxes className="w-4 h-4 text-amber-400" />
              {t.vanaheimEditingMacro}: {activeMacro.name}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {activeMacro.inputs
              .filter((p) => p.type !== 'exec')
              .map((pin) => (
                <span
                  key={pin.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-700 text-[11px] text-slate-200 font-mono"
                >
                  {pin.id}:{pin.type}
                  <button
                    type="button"
                    onClick={() => removeActiveMacroInputParam(pin.id)}
                    className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            <input
              type="text"
              value={newParamName}
              onChange={(e) => setNewParamName(e.target.value)}
              placeholder={t.vanaheimNewParamPlaceholder}
              className="w-28 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-100 font-mono"
            />
            <select
              value={newParamType}
              onChange={(e) => setNewParamType(e.target.value as Exclude<PinType, 'exec'>)}
              className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
            >
              <option value="entity">entity</option>
              <option value="number">number</option>
              <option value="string">string</option>
              <option value="boolean">boolean</option>
              <option value="duration">duration</option>
            </select>
            <button
              type="button"
              onClick={addActiveMacroInputParam}
              className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-100 text-[11px] font-semibold cursor-pointer"
            >
              + Pin
            </button>
          </div>
        </div>
      )}

      {/* Conflict / Error Banner */}
      {errorBanner && (
        <div
          className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
            errorBanner.kind === 'conflict'
              ? 'bg-amber-950/60 border-amber-500/40 text-amber-100'
              : 'bg-rose-950/60 border-rose-500/40 text-rose-100'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorBanner.text}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {graph && (
              <button
                type="button"
                onClick={() => downloadJson(`vanaheim_${graph.id}_local.json`, graph)}
                className="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-600 text-slate-100 hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.vanaheimDownloadLocal}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshSummariesAndInitial(graph?.id)}
              className="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-600 text-slate-100 hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.vanaheimReloadServer}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main workspace body */}
      {loadingList ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
          {t.vanaheimLoading}
        </div>
      ) : !graph ? (
        <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
          <div className="max-w-2xl w-full p-6 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-5">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/25 border border-violet-400/40 flex items-center justify-center">
                <Workflow className="w-6 h-6 text-violet-300" />
              </div>
              <h2 className="text-lg font-bold text-white">{t.vanaheimEmptyTitle}</h2>
              <p className="text-xs text-slate-400 leading-relaxed max-w-lg mx-auto">{t.vanaheimEmptyDesc}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {VANAHEIM_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => void handleCreateFromTemplate(tpl.id)}
                  className="text-left p-3.5 rounded-xl bg-slate-900/80 hover:bg-slate-800/90 border border-slate-800 hover:border-violet-400/50 transition cursor-pointer space-y-1"
                >
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>{lang === 'nb' ? tpl.nameNb : tpl.nameEn}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {lang === 'nb' ? tpl.descNb : tpl.descEn}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex">
            {/* Left Sidebar: Saved Graphs + Tabs (Nodes / Variables / Macros) */}
            {showSidebar && (
              <aside className="w-[260px] shrink-0 bg-slate-950/85 border-r border-slate-800/90 flex flex-col min-h-0">
                <div className="p-2.5 border-b border-slate-800/90 space-y-1.5 max-h-[140px] overflow-y-auto">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <FolderOpen className="w-3 h-3" />
                    <span>
                      {t.vanaheimGraphsTitle} ({summaries.length})
                    </span>
                  </div>
                  {summaries.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void openGraphById(item.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer flex items-center justify-between gap-2 ${
                        item.id === graph.id
                          ? 'bg-violet-500/15 border-violet-500/40 text-white font-semibold'
                          : 'bg-slate-900/50 border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                      }`}
                    >
                      <span className="truncate">{item.name}</span>
                      <span className="text-[10px] text-slate-500 tabular-nums shrink-0">{item.nodeCount}</span>
                    </button>
                  ))}
                </div>

                {/* Sidebar Mode Tabs: Entities | Nodes | Variables | Macros */}
                <div className="px-2 pt-2 border-b border-slate-800/80 grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => setSidebarTab('entities')}
                    className={`py-1.5 rounded-t-lg text-[10px] font-semibold border-b-2 cursor-pointer truncate ${
                      sidebarTab === 'entities'
                        ? 'border-emerald-400 text-emerald-200 bg-emerald-500/10'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.vanaheimPaletteEntities}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('nodes')}
                    className={`py-1.5 rounded-t-lg text-[10px] font-semibold border-b-2 cursor-pointer truncate ${
                      sidebarTab === 'nodes'
                        ? 'border-cyan-400 text-cyan-200 bg-cyan-500/10'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.vanaheimPaletteNodes}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('vars')}
                    className={`py-1.5 rounded-t-lg text-[10px] font-semibold border-b-2 cursor-pointer truncate ${
                      sidebarTab === 'vars'
                        ? 'border-fuchsia-400 text-fuchsia-200 bg-fuchsia-500/10'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.vanaheimVariablesShort} ({graph.variables.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('macros')}
                    className={`py-1.5 rounded-t-lg text-[10px] font-semibold border-b-2 cursor-pointer truncate ${
                      sidebarTab === 'macros'
                        ? 'border-amber-400 text-amber-200 bg-amber-500/10'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.vanaheimMacrosShort} ({(graph.macros ?? []).length})
                  </button>
                </div>

                {sidebarTab === 'entities' && (
                  <>
                    <div className="p-2.5 border-b border-slate-800/80 space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={entityQuery}
                          onChange={(e) => setEntityQuery(e.target.value)}
                          placeholder={t.vanaheimSearchEntities}
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setEntityGroupFilter('all')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                            entityGroupFilter === 'all'
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {t.vanaheimAllEntities}
                        </button>
                        {ENTITY_GROUPS.filter((g) => g.id !== 'other').map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => setEntityGroupFilter(g.id)}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                              entityGroupFilter === g.id
                                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                                : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                            }`}
                          >
                            {lang === 'nb' ? g.labelNb.split(' ')[0] : g.labelEn.split(' ')[0]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
                      {filteredEntities.length === 0 ? (
                        <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                          {t.vanaheimNoEntitiesFound}
                        </div>
                      ) : (
                        ENTITY_GROUPS.map((grp) => {
                          const items = filteredEntities.filter((e) => getEntityGroup(e.entity_id) === grp.id)
                          if (items.length === 0) return null
                          return (
                            <div key={grp.id} className="space-y-1">
                              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                                <span>{lang === 'nb' ? grp.labelNb : grp.labelEn}</span>
                                <span className="text-slate-600 tabular-nums">{items.length}</span>
                              </div>
                              {items.slice(0, 60).map((entity) => (
                                <button
                                  key={entity.entity_id}
                                  type="button"
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData('application/vanaheim-entity', entity.entity_id)
                                    e.dataTransfer.effectAllowed = 'move'
                                  }}
                                  onClick={() => openEntityPicker(entity)}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-800/90 border border-slate-800/90 hover:border-emerald-500/45 transition cursor-grab active:cursor-grabbing space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="text-[11px] font-semibold text-slate-100 truncate">
                                      {getEntityFriendlyName(entity)}
                                    </span>
                                    <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono shrink-0 ${grp.badgeClass}`}>
                                      {formatEntityLiveBadge(entity)}
                                    </span>
                                  </div>
                                  <div className="text-[9px] font-mono text-slate-500 truncate">
                                    {entity.entity_id}
                                  </div>
                                </button>
                              ))}
                            </div>
                          )
                        })
                      )}
                    </div>
                  </>
                )}

                {sidebarTab === 'nodes' && (
                  <>
                    <div className="p-2.5 border-b border-slate-800/80">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={paletteQuery}
                          onChange={(e) => setPaletteQuery(e.target.value)}
                          placeholder={t.vanaheimSearchNodes}
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
                      {CATEGORIES.map((cat) => {
                        const items = filteredRegistry.filter((def) => def.category === cat)
                        if (items.length === 0) return null
                        const meta = CATEGORY_META[cat]
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {lang === 'nb' ? meta.labelNb : meta.labelEn}
                            </div>
                            {items.map((def) => (
                              <button
                                key={def.type}
                                type="button"
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData('application/vanaheim-node', def.type)
                                  e.dataTransfer.effectAllowed = 'move'
                                }}
                                onClick={() => spawnNode(def.type)}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800/90 hover:border-slate-600 transition cursor-grab active:cursor-grabbing"
                              >
                                <div className="text-[11px] font-semibold text-slate-100">
                                  {lang === 'nb' ? def.titleNb : def.titleEn}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {lang === 'nb' ? def.subtitleNb : def.subtitleEn}
                                </div>
                              </button>
                            ))}
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}

                {sidebarTab === 'vars' && (
                  <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-fuchsia-300 flex items-center gap-1.5">
                        <Variable className="w-3.5 h-3.5" />
                        <span>{t.vanaheimAddVariable}</span>
                      </div>
                      <input
                        type="text"
                        value={newVarName}
                        onChange={(e) => setNewVarName(e.target.value)}
                        placeholder="my_variable"
                        className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] font-mono text-slate-100"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={newVarType}
                          onChange={(e) => setNewVarType(e.target.value as VanaheimVariable['type'])}
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
                        >
                          <option value="number">number</option>
                          <option value="string">string</option>
                          <option value="boolean">boolean</option>
                          <option value="entity">entity</option>
                          <option value="duration">duration</option>
                        </select>
                        <input
                          type="text"
                          value={newVarInit}
                          onChange={(e) => setNewVarInit(e.target.value)}
                          placeholder="init"
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] font-mono text-slate-100"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={addVariable}
                        className="w-full py-1.5 rounded-lg bg-fuchsia-600/30 border border-fuchsia-400/50 hover:bg-fuchsia-600/45 text-fuchsia-100 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.vanaheimAddVariable}</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {graph.variables.map((v) => (
                        <div
                          key={v.name}
                          className="p-2 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[11px] text-fuchsia-200 truncate">{v.name}</span>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-slate-500">{v.type}</span>
                              <button
                                type="button"
                                onClick={() => removeVariable(v.name)}
                                className="text-slate-500 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => spawnNode('var.get', undefined, { varName: v.name })}
                              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                            >
                              + Get
                            </button>
                            <button
                              type="button"
                              onClick={() => spawnNode('var.set', undefined, { varName: v.name, fallbackValue: v.initialValue })}
                              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-fuchsia-300 cursor-pointer"
                            >
                              + Set
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sidebarTab === 'macros' && (
                  <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <Boxes className="w-3.5 h-3.5" />
                        <span>{t.vanaheimNewMacro}</span>
                      </div>
                      <input
                        type="text"
                        value={newMacroName}
                        onChange={(e) => setNewMacroName(e.target.value)}
                        placeholder={t.vanaheimMacroNamePlaceholder}
                        className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') addMacro()
                        }}
                      />
                      <button
                        type="button"
                        onClick={addMacro}
                        className="w-full py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/50 hover:bg-amber-500/35 text-amber-100 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.vanaheimNewMacro}</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {(graph.macros ?? []).map((m) => (
                        <div
                          key={m.id}
                          className={`p-2 rounded-lg border space-y-1.5 ${
                            activeMacroId === m.id
                              ? 'bg-amber-500/15 border-amber-400/50'
                              : 'bg-slate-900/70 border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-amber-100 truncate">{m.name}</span>
                            <button
                              type="button"
                              onClick={() => deleteMacro(m.id)}
                              className="text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMacroId(m.id)
                                setSelectedNodeId(null)
                                window.setTimeout(() => void reactFlow.fitView({ padding: 0.25, duration: 220 }), 40)
                              }}
                              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-amber-200 cursor-pointer"
                            >
                              {t.vanaheimEditMacroBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMacroId(null)
                                spawnNode('macro.call', undefined, { macroId: m.id, paramValues: {} })
                              }}
                              className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-cyan-300 cursor-pointer"
                            >
                              + {t.vanaheimInsertMacroCall}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </aside>
            )}

            {/* Center: Blueprint Canvas */}
            <div
              ref={canvasWrapperRef}
              className="flex-1 min-w-0 relative bg-[#090d16]"
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(e) => {
                e.preventDefault()
                const entityId = e.dataTransfer.getData('application/vanaheim-entity')
                if (entityId && states[entityId]) {
                  openEntityPicker(states[entityId], { x: e.clientX, y: e.clientY })
                  return
                }
                const nodeType = e.dataTransfer.getData('application/vanaheim-node')
                if (!nodeType) return
                const pos = reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
                spawnNode(nodeType, pos)
              }}
            >
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onConnectStart={onConnectStart}
                onConnectEnd={onConnectEnd}
                isValidConnection={isValidConnection}
                onPaneClick={() => {
                  setSelectedNodeId(null)
                  setContextMenu(null)
                  setEntityDropMenu(null)
                  setPinDropMenu(null)
                }}
                onPaneContextMenu={(e) => {
                  e.preventDefault()
                  const rect = canvasWrapperRef.current?.getBoundingClientRect()
                  const flowPos = reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
                  setEntityDropMenu(null)
                  setPinDropMenu(null)
                  setContextMenu({
                    screenX: Math.min(e.clientX - (rect?.left ?? 0), (rect?.width ?? 400) - 240),
                    screenY: Math.min(e.clientY - (rect?.top ?? 0), (rect?.height ?? 400) - 260),
                    flowX: flowPos.x,
                    flowY: flowPos.y,
                    query: '',
                  })
                }}
                onNodeClick={(_, node) => {
                  setSelectedNodeId(node.id)
                  setContextMenu(null)
                  setEntityDropMenu(null)
                  setPinDropMenu(null)
                }}
                fitView
                fitViewOptions={FIT_VIEW_OPTIONS}
                deleteKeyCode={DELETE_KEY_CODES}
                className="dark"
                proOptions={PRO_OPTIONS}
              >
                <Background variant={BackgroundVariant.Lines} gap={24} size={1} color="#141e33" />
                <MiniMap
                  pannable
                  zoomable
                  style={{ background: '#0b1120', border: '1px solid #1e293b' }}
                  nodeColor={(node) => {
                    const vn = (node.data as BlueprintFlowNode['data'] | undefined)?.vanaheimNode
                    const cat = vn ? getNodeDefinition(vn.type)?.category : undefined
                    if (cat === 'trigger') return '#f43f5e'
                    if (cat === 'flow') return '#6366f1'
                    if (cat === 'data') return '#10b981'
                    if (cat === 'variable') return '#d946ef'
                    if (cat === 'macro') return '#f59e0b'
                    if (cat === 'raw') return '#f59e0b'
                    return '#22d3ee'
                  }}
                />
                <Controls showInteractive={false} />
              </ReactFlow>

              {contextMenu && (
                <div
                  style={{ left: Math.max(8, contextMenu.screenX), top: Math.max(8, contextMenu.screenY) }}
                  className="absolute z-30 w-[235px] rounded-xl bg-slate-950/95 border border-slate-700 shadow-2xl overflow-hidden backdrop-blur-md"
                >
                  <div className="p-2 border-b border-slate-800">
                    <input
                      autoFocus
                      type="text"
                      value={contextMenu.query}
                      onChange={(e) => setContextMenu({ ...contextMenu, query: e.target.value })}
                      placeholder={t.vanaheimAddNodePlaceholder}
                      className="w-full px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setContextMenu(null)
                        if (e.key === 'Enter' && contextMenuMatches[0]) {
                          spawnNode(contextMenuMatches[0].type, {
                            x: contextMenu.flowX,
                            y: contextMenu.flowY,
                          })
                        }
                      }}
                    />
                  </div>
                  <div className="max-h-[240px] overflow-y-auto p-1 space-y-0.5">
                    {contextMenuMatches.map((def) => (
                      <button
                        key={def.type}
                        type="button"
                        onClick={() =>
                          spawnNode(def.type, { x: contextMenu.flowX, y: contextMenu.flowY })
                        }
                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs text-slate-200 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="truncate">{lang === 'nb' ? def.titleNb : def.titleEn}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] ${CATEGORY_META[def.category].badge}`}>
                          {def.category}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Entity Action Picker (when dropping or clicking an HA entity) */}
              {entityDropMenu && (
                <div
                  style={{ left: entityDropMenu.screenX, top: entityDropMenu.screenY }}
                  className="absolute z-30 w-[275px] rounded-xl bg-slate-950/95 border border-emerald-500/50 shadow-2xl overflow-hidden backdrop-blur-md"
                >
                  <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 bg-emerald-950/35">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {getEntityFriendlyName(entityDropMenu.entity)}
                      </div>
                      <div className="text-[10px] font-mono text-emerald-300/80 truncate">
                        {entityDropMenu.entity.entity_id} · {formatEntityLiveBadge(entityDropMenu.entity)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEntityDropMenu(null)}
                      className="text-slate-400 hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-[260px] overflow-y-auto p-1.5 space-y-1">
                    {getEntityPresets(entityDropMenu.entity).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => pickEntityPreset(preset)}
                        className="w-full text-left px-2.5 py-2 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-800 hover:border-emerald-400/50 transition cursor-pointer space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {lang === 'nb' ? preset.labelNb : preset.labelEn}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                              preset.kind === 'trigger'
                                ? 'bg-rose-500/20 text-rose-200'
                                : preset.kind === 'data'
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : preset.kind === 'wait'
                                    ? 'bg-indigo-500/20 text-indigo-200'
                                    : 'bg-cyan-500/20 text-cyan-200'
                            }`}
                          >
                            {preset.kind}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {lang === 'nb' ? preset.descNb : preset.descEn}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Context-Aware Pin-Drop Suggestion Menu (drag from any pin -> drop in empty space) */}
              {pinDropMenu && (
                <div
                  style={{ left: pinDropMenu.screenX, top: pinDropMenu.screenY }}
                  className="absolute z-30 w-[285px] rounded-xl bg-slate-950/95 border border-cyan-500/55 shadow-2xl overflow-hidden backdrop-blur-md"
                >
                  <div className="px-3 py-2 border-b border-slate-800 bg-cyan-950/35 flex items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-cyan-100 flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: PIN_COLORS[pinDropMenu.fromPinType] }}
                      />
                      <span>
                        {pinDropMenu.fromDirection === 'out'
                          ? t.vanaheimPinDropNextTitle
                          : t.vanaheimPinDropPrevTitle}{' '}
                        ({pinDropMenu.fromPinType})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPinDropMenu(null)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-2 border-b border-slate-800">
                    <input
                      autoFocus
                      type="text"
                      value={pinDropMenu.query}
                      onChange={(e) => setPinDropMenu({ ...pinDropMenu, query: e.target.value })}
                      placeholder={t.vanaheimPinDropSearch}
                      className="w-full px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setPinDropMenu(null)
                        if (e.key === 'Enter' && pinDropSuggestions[0]) {
                          pickPinSuggestion(pinDropSuggestions[0])
                        }
                      }}
                    />
                  </div>

                  <div className="max-h-[260px] overflow-y-auto p-1.5 space-y-2">
                    {pinDropSuggestions.length === 0 ? (
                      <div className="p-2 text-[11px] text-slate-400 text-center">
                        {t.vanaheimPinDropEmpty}
                      </div>
                    ) : (
                      (['recommended', 'entities', 'nodes'] as const).map((grp) => {
                        const items = pinDropSuggestions.filter((s) => s.group === grp).slice(0, grp === 'entities' ? 12 : 20)
                        if (items.length === 0) return null
                        const grpTitle =
                          grp === 'recommended'
                            ? t.vanaheimPinDropRecommended
                            : grp === 'entities'
                              ? t.vanaheimPinDropYourEntities
                              : t.vanaheimPinDropOtherNodes
                        return (
                          <div key={grp} className="space-y-0.5">
                            <div className="px-2 text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                              {grpTitle}
                            </div>
                            {items.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => pickPinSuggestion(s)}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs text-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11px] font-semibold truncate">
                                    {lang === 'nb' ? s.titleNb : s.titleEn}
                                  </div>
                                  <div className="text-[9px] text-slate-400 truncate">
                                    {lang === 'nb' ? s.subtitleNb : s.subtitleEn}
                                  </div>
                                </div>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] shrink-0 ${CATEGORY_META[s.category].badge}`}
                                >
                                  {s.category}
                                </span>
                              </button>
                            ))}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )}

              <div className="pointer-events-none absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800/80 text-[10px] text-slate-400">
                {t.vanaheimCanvasHint}
              </div>
            </div>

            {/* Right Panel: Node Inspector (Properties + Per-node YAML Tab) */}
            <div className="w-[325px] shrink-0 min-h-0">
              <NodeInspector
                graph={graph}
                selectedNode={selectedNode}
                nodeYaml={
                  selectedNode
                    ? activeMacro
                      ? macroCompiled?.nodeYamlById[selectedNode.id]
                      : compiled?.nodeYamlById[selectedNode.id]
                    : undefined
                }
                diagnostics={
                  activeMacro
                    ? macroCompiled?.diagnostics.filter((d) => d.nodeId === selectedNode?.id) ?? []
                    : compiled?.diagnostics ?? []
                }
                states={states}
                onUpdateNode={updateNode}
                onDeleteNode={deleteNode}
                onUpdateGraphMeta={(updater) => pushGraphChange(updater, true)}
                onDeleteGraph={() => void handleDeleteGraph()}
                onOpenMacroEditor={(id) => {
                  setActiveMacroId(id)
                  setSelectedNodeId(null)
                  window.setTimeout(() => void reactFlow.fitView({ padding: 0.25, duration: 220 }), 40)
                }}
              />
            </div>
          </div>

          {bottomDrawer === 'yaml' && compiled && (
            <FullYamlPanel
              graphId={graph.id}
              compiled={compiled}
              selectedNodeId={activeMacro ? null : selectedNodeId}
              onSelectNodeFromYaml={focusNode}
              onHoverNodeFromYaml={setHoveredYamlNodeId}
              onClose={() => setBottomDrawer('none')}
            />
          )}

          {(bottomDrawer === 'sim' || bottomDrawer === 'trace') && compiled && (
            <DebugTracePanel
              mode={bottomDrawer}
              onChangeMode={(m) => setBottomDrawer(m)}
              onClose={() => setBottomDrawer('none')}
              graph={graph}
              compiled={compiled}
              states={states}
              haConnected={haConnected}
              selectedTriggerId={selectedTriggerId}
              onSelectTriggerId={setSelectedTriggerId}
              entityOverrides={entityOverrides}
              onChangeOverride={(eid, val) => setEntityOverrides((prev) => ({ ...prev, [eid]: val }))}
              waitOutcome={waitOutcome}
              onChangeWaitOutcome={setWaitOutcome}
              simulateServiceError={simulateServiceError}
              onChangeSimulateServiceError={setSimulateServiceError}
              simulation={simulation}
              activeStepIndex={activeStepIndex}
              isPlaying={isPlaying}
              onRunSimulation={handleRunSimulation}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSelectStep={(idx) => {
                setIsPlaying(false)
                setActiveStepIndex(idx)
              }}
              onClearSimulation={() => {
                setIsPlaying(false)
                setSimulation(null)
                setActiveStepIndex(-1)
              }}
              onFocusNode={focusNode}
              fetchAutomationTraces={fetchAutomationTraces}
              fetchAutomationTraceDetail={fetchAutomationTraceDetail}
              activeTraceDetail={activeTraceDetail}
              onSelectTraceDetail={(detail) => {
                setSimulation(null)
                setActiveStepIndex(-1)
                setIsPlaying(false)
                setActiveTraceDetail(detail)
              }}
            />
          )}
        </div>
      )}
      {deployModalOpen && graph && compiled && (
        <DeployModal
          graph={graph}
          compiled={compiled}
          dirty={dirty}
          canDeploy={canDeploy}
          deployedEntity={deployedHaEntity}
          onSaveBeforeDeploy={handleSave}
          onRestoreGraph={(restored) => {
            pushGraphChange(() => restored, true)
            setActiveMacroId(null)
            setSelectedNodeId(null)
          }}
          onToggleHaEntity={onCallService ? handleToggleDeployedHa : undefined}
          onDeployedConfigChange={setDeployedHaConfig}
          onClose={() => setDeployModalOpen(false)}
        />
      )}

      {importModalOpen && (
        <ImportYamlModal
          existingIds={summaries.map((s) => s.id)}
          onImport={(imported) => void handleImportGraph(imported)}
          onClose={() => setImportModalOpen(false)}
        />
      )}
    </div>
  )
}

export default function VanaheimView(props: VanaheimViewProps) {
  return (
    <ReactFlowProvider>
      <VanaheimWorkspace {...props} />
    </ReactFlowProvider>
  )
}
