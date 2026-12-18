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
  type OnEdgesChange,
  type OnNodesChange,
  useReactFlow,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  FilePlus2,
  FolderOpen,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Undo2,
  Workflow,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import { compileVanaheimGraph } from './compiler/compileToHaYaml'
import { BlueprintNode, type BlueprintFlowNode } from './components/BlueprintNode'
import { FullYamlPanel } from './components/FullYamlPanel'
import { NodeInspector } from './components/NodeInspector'
import {
  CATEGORY_META,
  NODE_REGISTRY,
  PIN_COLORS,
  arePinTypesCompatible,
  createNodeInstance,
  createStarterGraph,
  findPin,
  getNodeDefinition,
  slugifyGraphId,
} from './nodes/registry'
import {
  VanaheimApiError,
  deleteVanaheimGraph,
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
  VanaheimNode,
} from './types/graph'

export interface VanaheimViewProps {
  states: Record<string, HAEntityState>
}

const NODE_TYPES: NodeTypes = {
  blueprint: BlueprintNode,
}

const CATEGORIES: NodeCategory[] = ['trigger', 'flow', 'data', 'action', 'raw']
const MAX_HISTORY = 40

function createEmptyGraph(name: string): VanaheimGraph {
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
  }
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function VanaheimWorkspace({ states }: VanaheimViewProps) {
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

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredYamlNodeId, setHoveredYamlNodeId] = useState<string | null>(null)
  const [showSidebar, setShowSidebar] = useState(true)
  const [showFullYaml, setShowFullYaml] = useState(true)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [newGraphName, setNewGraphName] = useState('')
  const [creatingGraph, setCreatingGraph] = useState(false)

  // Right-click canvas spawn menu
  const [contextMenu, setContextMenu] = useState<{
    screenX: number
    screenY: number
    flowX: number
    flowY: number
    query: string
  } | null>(null)

  // Undo / Redo stacks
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
        setGraph(loaded.graph)
        setRevision(loaded.revision)
        setDirty(false)
        setUndoStack([])
        setRedoStack([])
        setSelectedNodeId(null)
      } else {
        setGraph(null)
        setRevision(null)
        setDirty(false)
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
      setGraph(loaded.graph)
      setRevision(loaded.revision)
      setDirty(false)
      setUndoStack([])
      setRedoStack([])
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

  const handleSave = useCallback(async () => {
    if (!graph || saving) return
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
    } catch (err) {
      if (err instanceof VanaheimApiError && err.code === 'conflict') {
        setErrorBanner({ kind: 'conflict', text: t.vanaheimConflictMessage })
      } else {
        setErrorBanner({ kind: 'error', text: t.vanaheimErrSaveFailed })
      }
    } finally {
      setSaving(false)
    }
  }, [graph, revision, saving, t.vanaheimConflictMessage, t.vanaheimErrSaveFailed, t.vanaheimSaved])

  const handleCreateGraph = async (mode: 'starter' | 'blank', customName?: string) => {
    const name = (customName ?? newGraphName).trim() || (mode === 'starter' ? t.vanaheimStarterName : t.vanaheimUntitledGraph)
    const fresh = mode === 'starter' ? createStarterGraph(name) : createEmptyGraph(name)
    setSaving(true)
    setErrorBanner(null)
    try {
      const res = await saveVanaheimGraph(fresh, null)
      setGraph({ ...fresh, updatedAt: res.updatedAt })
      setRevision(res.revision)
      setDirty(false)
      setUndoStack([])
      setRedoStack([])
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

  // Keyboard shortcuts (Ctrl+S, Ctrl+Z, Ctrl+Y)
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

  // Live compilation of current graph
  const compiled = useMemo(() => (graph ? compileVanaheimGraph(graph) : null), [graph])

  // Convert VanaheimGraph nodes -> ReactFlow nodes
  const flowNodes: BlueprintFlowNode[] = useMemo(() => {
    if (!graph || !compiled) return []
    return graph.nodes.map((node) => ({
      id: node.id,
      type: 'blueprint',
      position: node.position,
      selected: node.id === selectedNodeId,
      data: {
        vanaheimNode: node,
        lang,
        diagnostics: compiled.diagnostics.filter((d) => d.nodeId === node.id),
        highlightedFromYaml: hoveredYamlNodeId === node.id,
        isYamlOverridden: Boolean(node.yamlOverride?.enabled),
      },
    }))
  }, [compiled, graph, hoveredYamlNodeId, lang, selectedNodeId])

  // Convert VanaheimGraph edges -> ReactFlow edges
  const flowEdges: Edge[] = useMemo(() => {
    if (!graph) return []
    return graph.edges.map((edge) => {
      const isExec = edge.pinType === 'exec'
      const color = PIN_COLORS[edge.pinType] ?? '#94a3b8'
      return {
        id: edge.id,
        source: edge.source,
        sourceHandle: edge.sourceHandle,
        target: edge.target,
        targetHandle: edge.targetHandle,
        type: 'default',
        animated: false,
        style: {
          stroke: color,
          strokeWidth: isExec ? 2.8 : 2.1,
          opacity: isExec ? 0.95 : 0.85,
        },
      }
    })
  }, [graph])

  const onNodesChange: OnNodesChange<BlueprintFlowNode> = useCallback(
    (changeset) => {
      if (!graph) return
      const changes = changeset.toArray()
      const hasStructural = changes.some((c) => c.type === 'remove')
      const hasPosition = changes.some((c) => c.type === 'position')
      const hasPositionEnd = changes.some((c) => c.type === 'position' && c.dragging === false)

      for (const ch of changes) {
        if (ch.type === 'select' && ch.selected) {
          setSelectedNodeId(ch.id)
        }
      }

      if (hasStructural || hasPosition) {
        const nextFlowNodes = changeset.applyTo(flowNodes)
        const nextById = new Map(nextFlowNodes.map((n) => [n.id, n]))
        const remainingIds = new Set(nextFlowNodes.map((n) => n.id))

        pushGraphChange(
          (prev) => ({
            ...prev,
            nodes: prev.nodes
              .filter((n) => remainingIds.has(n.id))
              .map((n) => {
                const moved = nextById.get(n.id)
                return moved
                  ? { ...n, position: { x: Math.round(moved.position.x), y: Math.round(moved.position.y) } }
                  : n
              }),
            edges: prev.edges.filter((e) => remainingIds.has(e.source) && remainingIds.has(e.target)),
          }),
          hasStructural || hasPositionEnd
        )
        if (selectedNodeId && !remainingIds.has(selectedNodeId)) {
          setSelectedNodeId(null)
        }
      }
    },
    [flowNodes, graph, pushGraphChange, selectedNodeId]
  )

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changeset) => {
      if (!graph) return
      const hasRemove = changeset.toArray().some((c) => c.type === 'remove')
      if (!hasRemove) return
      const nextFlowEdges = changeset.applyTo(flowEdges)
      const keepIds = new Set(nextFlowEdges.map((e) => e.id))
      pushGraphChange(
        (prev) => ({
          ...prev,
          edges: prev.edges.filter((e) => keepIds.has(e.id)),
        }),
        true
      )
    },
    [flowEdges, graph, pushGraphChange]
  )

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      if (!graph) return false
      if (!connection.source || !connection.target || !connection.sourceHandle || !connection.targetHandle) {
        return false
      }
      if (connection.source === connection.target) return false
      const srcNode = graph.nodes.find((n) => n.id === connection.source)
      const dstNode = graph.nodes.find((n) => n.id === connection.target)
      if (!srcNode || !dstNode) return false
      const srcPin = findPin(srcNode, connection.sourceHandle)
      const dstPin = findPin(dstNode, connection.targetHandle)
      if (!srcPin || !dstPin) return false
      if (srcPin.direction !== 'out' || dstPin.direction !== 'in') return false
      return arePinTypesCompatible(srcPin.type, dstPin.type)
    },
    [graph]
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!graph || !isValidConnection(connection)) return
      const srcNode = graph.nodes.find((n) => n.id === connection.source)
      const srcPin = srcNode && connection.sourceHandle ? findPin(srcNode, connection.sourceHandle) : undefined
      const pinType: PinType = srcPin?.type ?? 'any'

      const newEdge: VanaheimEdge = {
        id: `e_${connection.source}_${connection.sourceHandle}_${connection.target}_${connection.targetHandle}_${Date.now().toString(36)}`,
        source: connection.source!,
        sourceHandle: connection.sourceHandle!,
        target: connection.target!,
        targetHandle: connection.targetHandle!,
        pinType,
      }

      pushGraphChange((prev) => {
        // Exec outputs have at most 1 outgoing wire; data inputs have at most 1 incoming wire
        const filtered = prev.edges.filter((e) => {
          if (pinType === 'exec' && e.source === newEdge.source && e.sourceHandle === newEdge.sourceHandle) {
            return false
          }
          if (pinType !== 'exec' && e.target === newEdge.target && e.targetHandle === newEdge.targetHandle) {
            return false
          }
          return true
        })
        return { ...prev, edges: [...filtered, newEdge] }
      }, true)
    },
    [graph, isValidConnection, pushGraphChange]
  )

  const spawnNode = useCallback(
    (type: string, position?: { x: number; y: number }) => {
      if (!graph) return
      const pos =
        position ??
        (() => {
          const rect = canvasWrapperRef.current?.getBoundingClientRect()
          if (rect) {
            const center = reactFlow.screenToFlowPosition({
              x: rect.left + rect.width * 0.45 + (Math.random() * 60 - 30),
              y: rect.top + rect.height * 0.4 + (Math.random() * 60 - 30),
            })
            return center
          }
          return { x: 240, y: 180 }
        })()
      const created = createNodeInstance(type, pos)
      pushGraphChange((prev) => ({ ...prev, nodes: [...prev.nodes, created] }), true)
      setSelectedNodeId(created.id)
      setContextMenu(null)
    },
    [graph, pushGraphChange, reactFlow]
  )

  const updateNode = useCallback(
    (nodeId: string, updater: (node: VanaheimNode) => VanaheimNode) => {
      pushGraphChange(
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => (n.id === nodeId ? updater(n) : n)),
        }),
        true
      )
    },
    [pushGraphChange]
  )

  const deleteNode = useCallback(
    (nodeId: string) => {
      pushGraphChange(
        (prev) => ({
          ...prev,
          nodes: prev.nodes.filter((n) => n.id !== nodeId),
          edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        }),
        true
      )
      setSelectedNodeId((cur) => (cur === nodeId ? null : cur))
    },
    [pushGraphChange]
  )

  const focusNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId)
      const target = graph?.nodes.find((n) => n.id === nodeId)
      if (target) {
        void reactFlow.setCenter(target.position.x + 120, target.position.y + 60, { zoom: 1, duration: 250 })
      }
    },
    [graph, reactFlow]
  )

  const selectedNode = useMemo(
    () => (graph && selectedNodeId ? graph.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [graph, selectedNodeId]
  )

  const filteredRegistry = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase()
    if (!q) return NODE_REGISTRY
    return NODE_REGISTRY.filter((def) => {
      const hay = `${def.type} ${def.titleNb} ${def.titleEn} ${def.subtitleNb} ${def.subtitleEn}`.toLowerCase()
      return hay.includes(q)
    })
  }, [paletteQuery])

  const contextMenuMatches = useMemo(() => {
    if (!contextMenu) return []
    const q = contextMenu.query.trim().toLowerCase()
    if (!q) return NODE_REGISTRY
    return NODE_REGISTRY.filter((def) =>
      `${def.type} ${def.titleNb} ${def.titleEn}`.toLowerCase().includes(q)
    )
  }, [contextMenu])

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
              <div className="text-xs font-bold text-white leading-tight">Vanaheim</div>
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
                onClick={() => setShowFullYaml((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  showFullYaml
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
            </>
          )}
        </div>
      </div>

      {/* Inline New Graph Creator */}
      {creatingGraph && (
        <div className="px-4 py-2.5 bg-violet-950/35 border-b border-violet-500/30 flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newGraphName}
            onChange={(e) => setNewGraphName(e.target.value)}
            placeholder={t.vanaheimNewGraphPlaceholder}
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-violet-400"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateGraph('starter')
            }}
          />
          <button
            type="button"
            onClick={() => void handleCreateGraph('starter')}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.vanaheimCreateStarter}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCreateGraph('blank')}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium cursor-pointer"
          >
            {t.vanaheimCreateBlank}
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

      {/* Conflict / Error Banner (fail-closed, never silently overwrites) */}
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
        /* Empty welcome screen */
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-lg w-full p-6 rounded-2xl bg-slate-950/80 border border-slate-800 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/25 border border-violet-400/40 flex items-center justify-center">
              <Workflow className="w-6 h-6 text-violet-300" />
            </div>
            <h2 className="text-lg font-bold text-white">{t.vanaheimEmptyTitle}</h2>
            <p className="text-xs text-slate-400 leading-relaxed">{t.vanaheimEmptyDesc}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void handleCreateGraph('starter')}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:brightness-110 text-white text-xs font-semibold flex items-center gap-2 shadow-lg cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t.vanaheimCreateStarter}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCreateGraph('blank')}
                className="px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-200 text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t.vanaheimCreateBlank}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex">
            {/* Left Sidebar: Saved Graphs + Node Palette */}
            {showSidebar && (
              <aside className="w-[248px] shrink-0 bg-slate-950/85 border-r border-slate-800/90 flex flex-col min-h-0">
                {/* Saved graphs section */}
                <div className="p-2.5 border-b border-slate-800/90 space-y-1.5 max-h-[170px] overflow-y-auto">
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

                {/* Node palette */}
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
              </aside>
            )}

            {/* Center: Unreal Blueprint Canvas */}
            <div
              ref={canvasWrapperRef}
              className="flex-1 min-w-0 relative bg-[#090d16]"
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(e) => {
                e.preventDefault()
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
                isValidConnection={isValidConnection}
                onPaneClick={() => {
                  setSelectedNodeId(null)
                  setContextMenu(null)
                }}
                onPaneContextMenu={(e) => {
                  e.preventDefault()
                  const rect = canvasWrapperRef.current?.getBoundingClientRect()
                  const flowPos = reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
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
                }}
                fitView
                fitViewOptions={{ padding: 0.25 }}
                deleteKeyCode={['Backspace', 'Delete']}
                className="dark"
                proOptions={{ hideAttribution: true }}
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
                    if (cat === 'raw') return '#f59e0b'
                    return '#22d3ee'
                  }}
                />
                <Controls showInteractive={false} />
              </ReactFlow>

              {/* Right-click Quick Spawn Menu */}
              {contextMenu && (
                <div
                  style={{ left: Math.max(8, contextMenu.screenX), top: Math.max(8, contextMenu.screenY) }}
                  className="absolute z-30 w-[230px] rounded-xl bg-slate-950/95 border border-slate-700 shadow-2xl overflow-hidden backdrop-blur-md"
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
                  <div className="max-h-[220px] overflow-y-auto p-1 space-y-0.5">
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

              {/* Subtle bottom-left canvas hint */}
              <div className="pointer-events-none absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800/80 text-[10px] text-slate-400">
                {t.vanaheimCanvasHint}
              </div>
            </div>

            {/* Right Panel: Node Inspector (Properties + Per-node YAML Tab) */}
            <div className="w-[320px] shrink-0 min-h-0">
              <NodeInspector
                graph={graph}
                selectedNode={selectedNode}
                nodeYaml={selectedNode && compiled ? compiled.nodeYamlById[selectedNode.id] : undefined}
                diagnostics={compiled?.diagnostics ?? []}
                states={states}
                onUpdateNode={updateNode}
                onDeleteNode={deleteNode}
                onUpdateGraphMeta={(updater) => pushGraphChange(updater, true)}
                onDeleteGraph={() => void handleDeleteGraph()}
              />
            </div>
          </div>

          {/* Dockable Full Compiled HA Automation YAML Panel */}
          {showFullYaml && compiled && (
            <FullYamlPanel
              graphId={graph.id}
              compiled={compiled}
              selectedNodeId={selectedNodeId}
              onSelectNodeFromYaml={focusNode}
              onHoverNodeFromYaml={setHoveredYamlNodeId}
              onClose={() => setShowFullYaml(false)}
            />
          )}
        </div>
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
