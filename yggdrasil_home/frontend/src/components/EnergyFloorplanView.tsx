import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Building2,
  Compass,
  Cpu,
  Download,
  Droplets,
  Eye,
  Flame,
  Gauge,
  Grid,
  Home,
  ImagePlus,
  Layers,
  Lightbulb,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Pentagon,
  Plug,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Thermometer,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import { useFloorplan } from '../hooks/useFloorplan'
import { mainMeterColor, usePowerGoals } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import type { FloorplanFloor, FloorplanNode, FloorplanNodeIcon } from '../types/floorplan'
import type { HAEntityState } from '../types/ha'
import { formatNumberNb, bindingValue, parseNumericState } from '../utils/format'
import {
  computePolygonAreaM2,
  computePolygonBounds,
  computePolygonCentroid,
  computeSegmentLengthM,
  isPointInPolygon,
  polygonToSvgPath,
  type RoomShapePreset,
} from '../utils/geometry'
import { buildFloorplanFromHaStructure, type HAStructureSnapshot } from '../utils/haFloorplanImport'
import { AddFloorplanNodeModal } from './AddFloorplanNodeModal'
import { FootprintControlCard } from './FootprintControlCard'
import { House3DView } from './House3DView'
import { canControl } from '../services/serverSync'

interface EnergyFloorplanViewProps {
  healthReady: boolean
  minute: number
  states: Record<string, HAEntityState>
  mainPowerEntityId: string
  canImportFromHa: boolean
  onFetchHaStructure?: () => Promise<HAStructureSnapshot | null>
  serviceBusy: string | null
  onCallService: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId: string
  ) => void
}

const CANVAS_W = 1000
const STAGE_HEIGHTS = {
  S: 460,
  M: 600,
  L: 760,
  XL: 920,
} as const
type StageSizeKey = keyof typeof STAGE_HEIGHTS
const COLOR_SWATCHES = ['#22d3ee', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#3b82f6']

function getNodeIcon(icon: FloorplanNodeIcon) {
  switch (icon) {
    case 'meter':
      return Gauge
    case 'heater':
      return Flame
    case 'plug':
      return Plug
    case 'light':
      return Lightbulb
    case 'thermostat':
      return Thermometer
    case 'boiler':
      return Droplets
    case 'router':
      return Radio
    default:
      return Cpu
  }
}

function abbreviateLabel(label: string, explicitShort?: string): string {
  if (explicitShort && explicitShort.trim()) return explicitShort.trim()
  const cleaned = label.trim()
  if (cleaned.length <= 10) return cleaned
  return `${cleaned.slice(0, 9).trim()}…`
}

interface ResolvedNodeData {
  node: FloorplanNode
  entity?: HAEntityState
  controlEntity?: HAEntityState
  watts: number | null
  displayMetric: string
  subMetric: string
  shortName: string
  effectiveScale: number
  roomName: string | null
  isActive: boolean
  accentColor: string
  pillarHeightPx: number
  flowSpeedSec: number
}

function getFloorMeasuredWatts(floor: FloorplanFloor, states: Record<string, HAEntityState>): number {
  let sum = 0
  for (const n of floor.nodes) {
    if (n.isHub) continue
    const e = states[n.entityId]
    const unit = String(e?.attributes.unit_of_measurement ?? '')
    const val = parseNumericState(e)
    if (val !== null) {
      if (unit === 'W') sum += val
      else if (unit === 'kW') sum += val * 1000
    }
  }
  return Math.round(sum)
}

export function EnergyFloorplanView({
  healthReady,
  minute,
  states,
  mainPowerEntityId,
  canImportFromHa,
  onFetchHaStructure,
  serviceBusy,
  onCallService,
}: EnergyFloorplanViewProps) {
  const { t, locale } = useLanguage()
  const goals = usePowerGoals()
  const {
    floors,
    activeFloor,
    globalNodeScale,
    roof,
    setActiveFloorId,
    setGlobalNodeScale,
    updateRoof,
    addFloor,
    setActiveFloorScale,
    scaleFloorFootprintM2,
    deleteFloor,
    moveNode,
    updateNode,
    addNode,
    removeNode,
    addRoom,
    updateRoomMeta,
    setRoomShapePreset,
    moveRoomVertex,
    translateRoom,
    insertRoomVertex,
    removeRoomVertex,
    scaleRoomToArea,
    scaleRoomDimensions,
    removeRoom,
    setBackground,
    updateBackground,
    toggleShowRooms,
    resetFloorplan,
    replaceFloorplan,
    exportJson,
    importJson,
  } = useFloorplan()

  const [importingHa, setImportingHa] = useState(false)

  const [viewMode, setViewMode] = useState<'house3d' | '3d' | '2d'>('house3d')
  const [editMode, setEditMode] = useState(false)
  const [showFlow, setShowFlow] = useState(true)
  const [showHeatmap, setShowHeatmap] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const [useShortNames, setUseShortNames] = useState(true)
  const [stageSize, setStageSize] = useState<StageSizeKey>('M')
  const [wideCanvas, setWideCanvas] = useState(false)
  const [hoveredNode, setHoveredNode] = useState<{ id: string; x: number; y: number } | null>(null)
  const sceneContainerRef = useRef<HTMLDivElement | null>(null)

  const stageHeightPx = STAGE_HEIGHTS[stageSize]
  const aspectRatio = Math.max(0.6, Math.min(2.3, activeFloor.widthM / Math.max(1, activeFloor.heightM)))
  const canvasH = Math.round(CANVAS_W / aspectRatio)

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null)
  const [addNodeOpen, setAddNodeOpen] = useState(false)
  const [newFloorOpen, setNewFloorOpen] = useState(false)
  const [newFloorName, setNewFloorName] = useState('')
  const [newFloorW, setNewFloorW] = useState('12.0')
  const [newFloorH, setNewFloorH] = useState('7.5')
  const [importError, setImportError] = useState<string | null>(null)

  // 3D-kamera
  const [tilt, setTilt] = useState(54)
  const [rotate, setRotate] = useState(-28)
  const [zoom, setZoom] = useState(0.92)
  const [zoom2d, setZoom2d] = useState(1.0)

  // Musehjul-zoom i både 2D og 3D-etasjevisning (uten å scrolle siden)
  useEffect(() => {
    const el = sceneContainerRef.current
    if (!el || viewMode === 'house3d') return
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      const delta = -Math.sign(e.deltaY) * 0.06
      if (viewMode === '3d') {
        setZoom((prev) => Math.max(0.5, Math.min(1.65, Number((prev + delta).toFixed(2)))))
      } else {
        setZoom2d((prev) => Math.max(0.65, Math.min(1.8, Number((prev + delta).toFixed(2)))))
      }
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [viewMode])

  // Drag states
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null)
  const [draggingVertex, setDraggingVertex] = useState<{ roomId: string; index: number } | null>(null)
  const draggingRoomRef = useRef<{ roomId: string; lastPctX: number; lastPctY: number } | null>(null)
  const orbitDragRef = useRef<{ startX: number; startY: number; startRot: number; startTilt: number } | null>(
    null
  )

  const planeRef = useRef<HTMLDivElement | null>(null)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const jsonInputRef = useRef<HTMLInputElement | null>(null)

  const totalMeterW = mainPowerEntityId ? bindingValue(states[mainPowerEntityId]) ?? 0 : 0

  const handleImportHaRooms = async () => {
    if (!onFetchHaStructure) return
    setImportError(null)
    setImportingHa(true)
    try {
      const structure = await onFetchHaStructure()
      if (!structure || structure.areas.length === 0) {
        setImportError(t.importHaRoomsEmpty)
        return
      }
      const next = buildFloorplanFromHaStructure(structure, states, mainPowerEntityId)
      replaceFloorplan(next)
      setSelectedRoomId(null)
      setSelectedNodeId(next.floors[0]?.nodes[0]?.id ?? null)
    } finally {
      setImportingHa(false)
    }
  }

  // Løs opp sanntidsdata for alle noder på aktiv etasje
  const resolvedNodes = useMemo<ResolvedNodeData[]>(() => {
    return activeFloor.nodes.map((node) => {
      const entity = states[node.entityId]
      const controlEntity = node.linkedControlEntityId ? states[node.linkedControlEntityId] : undefined
      const unit = String(entity?.attributes.unit_of_measurement ?? '')
      const numVal = parseNumericState(entity)

      let watts: number | null = null
      if (unit === 'W' && numVal !== null) watts = Math.round(numVal)
      else if (unit === 'kW' && numVal !== null) watts = Math.round(numVal * 1000)

      const isClimate = node.entityId.startsWith('climate.')
      const hvacAction = String(controlEntity?.attributes.hvac_action ?? entity?.attributes.hvac_action ?? '')
      const isHeating = hvacAction === 'heating'
      const isActive =
        (watts !== null && watts >= 5) ||
        isHeating ||
        entity?.state === 'on' ||
        Boolean(node.isHub && totalMeterW > 0)

      let displayMetric = '—'
      let subMetric = ''
      if (watts !== null) {
        displayMetric = `${formatNumberNb(watts, 0, locale)} W`
        if (controlEntity && typeof controlEntity.attributes.current_temperature === 'number') {
          subMetric = `${formatNumberNb(controlEntity.attributes.current_temperature, 1, locale)} °C`
        } else if (totalMeterW > 0 && !node.isHub) {
          subMetric = `${formatNumberNb((watts / totalMeterW) * 100, 0, locale)} %`
        }
      } else if (isClimate && entity) {
        const curT =
          typeof entity.attributes.current_temperature === 'number'
            ? entity.attributes.current_temperature
            : null
        const tgtT = typeof entity.attributes.temperature === 'number' ? entity.attributes.temperature : null
        displayMetric = `${formatNumberNb(curT, 1, locale)} °C`
        subMetric = tgtT !== null ? `→ ${formatNumberNb(tgtT, 1, locale)} °C` : entity.state
      } else if (numVal !== null) {
        displayMetric = `${formatNumberNb(numVal, unit === '°C' ? 1 : 0, locale)} ${unit}`.trim()
      } else if (entity) {
        displayMetric = entity.state
      }

      let accentColor = '#22d3ee'
      if (node.isHub) {
        accentColor = mainMeterColor(totalMeterW, goals)
      } else if (watts !== null) {
        accentColor = watts >= 800 ? '#f59e0b' : watts >= 100 ? '#38bdf8' : watts >= 5 ? '#10b981' : '#64748b'
      } else if (isClimate) {
        accentColor = isHeating ? '#f59e0b' : entity?.state === 'heat' ? '#ec4899' : '#64748b'
      } else if (node.icon === 'thermostat') {
        accentColor = '#a855f7'
      }

      const pillarWatts = node.isHub ? Math.min(totalMeterW, 6000) * 0.45 : watts ?? (isHeating ? 450 : 0)
      const pillarHeightPx = isActive
        ? Math.round(24 + Math.min(1, pillarWatts / 1800) * 86)
        : 14

      const flowSpeedSec =
        watts !== null && watts > 0
          ? Math.max(0.75, Math.min(4.8, 4.4 - Math.log10(watts + 10) * 1.05))
          : 4.5

      const nodeScale = typeof node.scale === 'number' ? node.scale : 1
      const effectiveScale = Math.max(0.45, Math.min(1.8, globalNodeScale * nodeScale))
      const containingRoom =
        activeFloor.rooms.find((rm) => isPointInPolygon({ x: node.x, y: node.y }, rm.points))?.name ?? null

      return {
        node,
        entity,
        controlEntity,
        watts,
        displayMetric,
        subMetric,
        shortName: abbreviateLabel(node.label, node.shortLabel),
        effectiveScale,
        roomName: containingRoom,
        isActive,
        accentColor,
        pillarHeightPx: Math.round(pillarHeightPx * Math.min(1.25, Math.max(0.7, effectiveScale))),
        flowSpeedSec,
      }
    })
  }, [activeFloor.nodes, activeFloor.rooms, globalNodeScale, states, locale, totalMeterW, goals])

  const hubNode = useMemo(
    () => resolvedNodes.find((r) => r.node.isHub) ?? null,
    [resolvedNodes]
  )

  // Hvis etasjen ikke har hovedmåler, opprett virtuell stigeledning fra hovedtavle
  const flowOrigin = useMemo(() => {
    if (hubNode) {
      return {
        x: hubNode.node.x,
        y: hubNode.node.y,
        color: hubNode.accentColor,
        isVirtualRiser: false,
      }
    }
    return {
      x: 8,
      y: 22,
      color: '#22d3ee',
      isVirtualRiser: true,
    }
  }, [hubNode])

  const selectedNode = useMemo(
    () => resolvedNodes.find((r) => r.node.id === selectedNodeId) ?? null,
    [resolvedNodes, selectedNodeId]
  )

  const selectedRoom = useMemo(
    () => activeFloor.rooms.find((r) => r.id === selectedRoomId) ?? null,
    [activeFloor.rooms, selectedRoomId]
  )

  // Beregn eksakt areal (m²), centroid, bounds og effekt (point-in-polygon) for hvert rom
  const resolvedRooms = useMemo(() => {
    return activeFloor.rooms.map((room) => {
      const areaM2 = computePolygonAreaM2(room.points, activeFloor.widthM, activeFloor.heightM)
      const centroid = computePolygonCentroid(room.points)
      const bounds = computePolygonBounds(room.points, activeFloor.widthM, activeFloor.heightM)
      let watts = 0
      for (const r of resolvedNodes) {
        if (r.node.isHub || !r.watts) continue
        if (isPointInPolygon({ x: r.node.x, y: r.node.y }, room.points)) {
          watts += r.watts
        }
      }
      const wattsPerM2 = areaM2 > 0.2 ? watts / areaM2 : 0
      return {
        room,
        areaM2,
        centroid,
        bounds,
        watts,
        wattsPerM2,
        svgPath: polygonToSvgPath(room.points, CANVAS_W, canvasH),
      }
    })
  }, [activeFloor.rooms, activeFloor.widthM, activeFloor.heightM, resolvedNodes, canvasH])

  const totalFloorAreaM2 = useMemo(
    () => resolvedRooms.reduce((sum, r) => sum + r.areaM2, 0),
    [resolvedRooms]
  )

  const selectedRoomInfo = useMemo(
    () => resolvedRooms.find((r) => r.room.id === selectedRoomId) ?? null,
    [resolvedRooms, selectedRoomId]
  )

  // Pointer-håndtering (dra node, dra romhjørne, dra hele rommet i 2D, eller roter 3D-kamera)
  const getPlanePct = (clientX: number, clientY: number) => {
    if (!planeRef.current) return null
    const rect = planeRef.current.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    }
  }

  const handlePlanePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode === '2d') {
      if (draggingVertex) {
        const pt = getPlanePct(e.clientX, e.clientY)
        if (pt) moveRoomVertex(draggingVertex.roomId, draggingVertex.index, pt.x, pt.y)
        return
      }
      if (draggingNodeId) {
        const pt = getPlanePct(e.clientX, e.clientY)
        if (pt) moveNode(draggingNodeId, pt.x, pt.y)
        return
      }
      if (draggingRoomRef.current) {
        const pt = getPlanePct(e.clientX, e.clientY)
        if (pt) {
          const dx = pt.x - draggingRoomRef.current.lastPctX
          const dy = pt.y - draggingRoomRef.current.lastPctY
          draggingRoomRef.current.lastPctX = pt.x
          draggingRoomRef.current.lastPctY = pt.y
          translateRoom(draggingRoomRef.current.roomId, dx, dy)
        }
        return
      }
    }

    if (orbitDragRef.current && viewMode === '3d') {
      const dx = e.clientX - orbitDragRef.current.startX
      const dy = e.clientY - orbitDragRef.current.startY
      setRotate(Math.max(-75, Math.min(75, Math.round(orbitDragRef.current.startRot - dx * 0.28))))
      setTilt(Math.max(20, Math.min(68, Math.round(orbitDragRef.current.startTilt - dy * 0.22))))
    }
  }

  const handlePlanePointerUp = () => {
    setDraggingNodeId(null)
    setDraggingVertex(null)
    draggingRoomRef.current = null
    orbitDragRef.current = null
  }

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportError(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBackground({
          dataUrl: reader.result,
          fileName: file.name,
          opacity: 0.72,
          blueprintFilter: true,
        })
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const handleExportJson = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'energikart-fleretasjes.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportError(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const res = importJson(reader.result)
        if (!res.ok) setImportError(res.error ?? 'Ugyldig fil')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const toggleEditMode = () => {
    setEditMode((prev) => {
      const next = !prev
      if (next) setViewMode('2d')
      else setSelectedRoomId(null)
      return next
    })
  }

  const handleCreateFloor = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFloorName.trim()) return
    const w = Number.parseFloat(newFloorW) || 12
    const h = Number.parseFloat(newFloorH) || 7.44
    addFloor(newFloorName.trim(), w, h)
    setNewFloorName('')
    setNewFloorOpen(false)
    setSelectedNodeId(null)
    setSelectedRoomId(null)
  }

  const showRooms = !activeFloor.background || activeFloor.showStarterRoomsOverImage
  const gridFeedSpeed = Math.max(0.65, Math.min(3.2, 3.0 - (totalMeterW / 6000) * 2.2))

  return (
    <div className="flex flex-col gap-4">
      {/* Toppkort: Tittel + Etasjevelger + 2D/3D og verktøy */}
      <div className="glass-card rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/25 via-blue-500/20 to-violet-500/25 border border-cyan-400/35 flex items-center justify-center text-cyan-300">
              {viewMode === '3d' ? <Box className="w-5 h-5" /> : <MapIcon className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">{t.mapTitle}</h2>
              <p className="text-xs text-slate-400">{t.mapSub}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex bg-slate-900/90 border border-slate-700/80 rounded-xl p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setEditMode(false)
                  setSelectedRoomId(null)
                  setViewMode('house3d')
                }}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                  viewMode === 'house3d'
                    ? 'bg-gradient-to-r from-cyan-500/30 via-blue-500/25 to-violet-500/30 text-white border border-cyan-400/55 shadow-[0_0_16px_-4px_rgba(34,211,238,0.6)]'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                {t.modeHouse3d}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditMode(false)
                  setSelectedRoomId(null)
                  setViewMode('3d')
                }}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                  viewMode === '3d'
                    ? 'bg-gradient-to-r from-cyan-500/25 to-violet-500/25 text-white border border-cyan-400/45'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                {t.mode3d}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                  viewMode === '2d'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                {t.mode2d}
              </button>
            </div>

            <button
              type="button"
              onClick={toggleEditMode}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                editMode
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                  : 'bg-slate-900/80 border-slate-700/80 text-slate-200 hover:border-cyan-500/40'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              {editMode ? t.doneEditMap : t.editMap}
            </button>

            <button
              type="button"
              onClick={() => {
                const roomId = addRoom(`${t.addRoomBtn} ${activeFloor.rooms.length + 1}`, 'rect')
                setViewMode('2d')
                setEditMode(true)
                setSelectedNodeId(null)
                setSelectedRoomId(roomId)
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-violet-500/15 border border-violet-500/35 hover:bg-violet-500/25 text-violet-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Pentagon className="w-3.5 h-3.5" />
              {t.addRoomBtn}
            </button>

            <button
              type="button"
              onClick={() => setAddNodeOpen(true)}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-cyan-500/15 border border-cyan-500/35 hover:bg-cyan-500/25 text-cyan-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t.addDeviceToMap}
            </button>
          </div>
        </div>

        {/* Etasjevelger-linje */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Building2 className="w-4 h-4 text-cyan-400 mr-1" />
            {floors.map((floor) => {
              const isCurrent = floor.id === activeFloor.id
              const floorArea = floor.rooms.reduce(
                (s, r) => s + computePolygonAreaM2(r.points, floor.widthM, floor.heightM),
                0
              )
              const floorWatts = getFloorMeasuredWatts(floor, states)
              return (
                <button
                  key={floor.id}
                  type="button"
                  onClick={() => {
                    setActiveFloorId(floor.id)
                    setSelectedRoomId(null)
                    setSelectedNodeId(floor.nodes[0]?.id ?? null)
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-2 transition cursor-pointer ${
                    isCurrent
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <span>{floor.name}</span>
                  <span className="text-[10px] font-normal text-slate-400 tabular-nums">
                    {formatNumberNb(floorArea, 0, locale)} m²
                  </span>
                  {floorWatts > 0 && (
                    <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                      {formatNumberNb(floorWatts, 0, locale)} W
                    </span>
                  )}
                </button>
              )
            })}

            <button
              type="button"
              onClick={() => setNewFloorOpen((v) => !v)}
              className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-slate-900/50 border border-dashed border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-500/50 flex items-center gap-1 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.newFloorBtn}</span>
            </button>
          </div>

          <div className="text-xs text-slate-400 tabular-nums flex items-center gap-3">
            <span>
              {t.totalFloorArea}:{' '}
              <strong className="text-slate-100">{formatNumberNb(totalFloorAreaM2, 1, locale)} m²</strong>
            </span>
            <span className="hidden sm:inline text-slate-500">
              ({formatNumberNb(activeFloor.widthM, 1, locale)} × {formatNumberNb(activeFloor.heightM, 1, locale)} m)
            </span>
          </div>
        </div>

        {/* Inline skjema for å legge til ny etasje */}
        {newFloorOpen && (
          <form
            onSubmit={handleCreateFloor}
            className="rounded-xl bg-slate-900/85 border border-cyan-500/35 p-3 flex flex-wrap items-end gap-2.5 text-xs"
          >
            <div className="flex-1 min-w-[180px]">
              <label className="text-slate-400 block mb-1">{t.newFloorPromptName}</label>
              <input
                type="text"
                autoFocus
                value={newFloorName}
                onChange={(e) => setNewFloorName(e.target.value)}
                placeholder="2. etasje"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="w-28">
              <label className="text-slate-400 block mb-1">{t.floorWidthLabel}</label>
              <input
                type="number"
                step="0.1"
                min="2"
                max="60"
                value={newFloorW}
                onChange={(e) => setNewFloorW(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white tabular-nums"
              />
            </div>
            <div className="w-28">
              <label className="text-slate-400 block mb-1">{t.floorDepthLabel}</label>
              <input
                type="number"
                step="0.1"
                min="2"
                max="40"
                value={newFloorH}
                onChange={(e) => setNewFloorH(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={!newFloorName.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-40"
            >
              {t.addFloorConfirm}
            </button>
            <button
              type="button"
              onClick={() => setNewFloorOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Sekundær verktøylinje: Lag + Import/Eksport */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Layers className="w-3.5 h-3.5 text-slate-500 mr-0.5" />
            <button
              type="button"
              onClick={() => setShowFlow((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                showFlow
                  ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400'
              }`}
            >
              {t.layerFlow}
            </button>
            <button
              type="button"
              onClick={() => setShowHeatmap((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                showHeatmap
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400'
              }`}
            >
              {t.layerHeatmap}
            </button>
            <button
              type="button"
              onClick={toggleShowRooms}
              className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                showRooms
                  ? 'bg-violet-500/15 border-violet-500/35 text-violet-200'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400'
              }`}
            >
              {t.layerRooms}
            </button>
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                showLabels
                  ? 'bg-slate-800 border-slate-600 text-slate-100'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400'
              }`}
            >
              <Eye className="w-3 h-3 inline mr-1" />
              {t.layerLabels}
            </button>
            {showLabels && (
              <button
                type="button"
                onClick={() => setUseShortNames((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  useShortNames
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                    : 'bg-slate-900/60 border-slate-800 text-slate-400'
                }`}
              >
                {t.layerShortNames}
              </button>
            )}

            {/* Global enhetsstørrelse-slider */}
            <label className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900/75 border border-slate-800 text-slate-300">
              <span className="text-[11px] text-slate-400 whitespace-nowrap">{t.deviceSizeGlobal}</span>
              <input
                type="range"
                min={0.55}
                max={1.4}
                step={0.05}
                value={globalNodeScale}
                onChange={(e) => setGlobalNodeScale(Number(e.target.value))}
                className="w-20 accent-cyan-400"
              />
              <span className="text-[11px] font-semibold text-cyan-300 tabular-nums w-8 text-right">
                {Math.round(globalNodeScale * 100)}%
              </span>
            </label>

            {/* Visningsstørrelse (høyde S/M/L/XL + full bredde) */}
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900/75 border border-slate-800">
              <span className="text-[11px] text-slate-400 mr-0.5">{t.viewportSizeLabel}:</span>
              {(['S', 'M', 'L', 'XL'] as StageSizeKey[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setStageSize(sz)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition ${
                    stageSize === sz
                      ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setWideCanvas((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition cursor-pointer ${
                wideCanvas
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                  : 'bg-slate-900/75 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {wideCanvas ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{wideCanvas ? t.showSidebarBtn : t.expandCanvasBtn}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              onChange={handleUploadImage}
            />
            <input
              ref={jsonInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportJsonFile}
            />

            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700 hover:border-cyan-500/40 text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t.importLayout}</span>
            </button>
            {canImportFromHa && onFetchHaStructure && (
              <button
                type="button"
                disabled={importingHa}
                onClick={() => void handleImportHaRooms()}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-emerald-200 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{importingHa ? t.importingHaRooms : t.importHaRoomsBtn}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportJson}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-slate-600 text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.exportJsonBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-slate-600 text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.importJsonBtn}</span>
            </button>
            <button
              type="button"
              onClick={resetFloorplan}
              title={t.resetMapBtn}
              className="p-1.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-slate-600 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {importError && (
          <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-1.5">
            {t.importErrorPrefix} {importError}
          </div>
        )}
      </div>

      {/* Hovedområde: 3D Hus (alle etasjer) ELLER Enkeltetasje 2D/3D */}
      {viewMode === 'house3d' ? (
        <House3DView
          healthReady={healthReady}
          minute={minute}
          floors={floors}
          activeFloorId={activeFloor.id}
          roof={roof}
          states={states}
          mainPowerEntityId={mainPowerEntityId}
          globalNodeScale={globalNodeScale}
          stageHeightPx={stageHeightPx}
          wideCanvas={wideCanvas}
          showFlow={showFlow}
          showHeatmap={showHeatmap}
          showLabels={showLabels}
          serviceBusy={serviceBusy}
          onSelectFloor={(floorId) => {
            setActiveFloorId(floorId)
            setSelectedRoomId(null)
          }}
          onOpenFloorMode={(floorId, mode) => {
            setActiveFloorId(floorId)
            setSelectedRoomId(null)
            setViewMode(mode)
            setEditMode(mode === '2d')
          }}
          onQuickAddSecondFloor={() => {
            addFloor(`${floors.length + 1}. etasje`, activeFloor.widthM, activeFloor.heightM)
          }}
          onUpdateRoof={updateRoof}
          onScaleAreaM2={scaleFloorFootprintM2}
          onSetDimensions={setActiveFloorScale}
          onDeleteFloor={deleteFloor}
          onCallService={onCallService}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          ref={sceneContainerRef}
          className={`${
            wideCanvas ? 'xl:col-span-12' : 'xl:col-span-9'
          } glass-card rounded-2xl relative overflow-hidden select-none transition-all ${
            viewMode === '3d' ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          style={{ minHeight: `${stageHeightPx}px` }}
          onPointerDown={(e) => {
            if (viewMode === '3d' && !(e.target as HTMLElement).closest('button')) {
              orbitDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                startRot: rotate,
                startTilt: tilt,
              }
            }
          }}
          onPointerMove={handlePlanePointerMove}
          onPointerUp={handlePlanePointerUp}
          onPointerLeave={() => {
            handlePlanePointerUp()
            setHoveredNode(null)
          }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(34,211,238,0.08)_0%,rgba(8,12,20,0.95)_75%)] pointer-events-none" />

          {/* Topp HUD */}
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
            <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-500/30 text-xs flex items-center gap-2 shadow-lg">
              <Zap className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
              <span className="text-slate-400">{activeFloor.name}:</span>
              <span className="font-bold text-white tabular-nums">
                {formatNumberNb(totalFloorAreaM2, 1, locale)} m²
              </span>
              <span className="text-slate-600">·</span>
              <span className="font-bold text-cyan-300 tabular-nums">
                {formatNumberNb(totalMeterW, 0, locale)} W
              </span>
            </div>
            <div className="hidden md:block px-2.5 py-1.5 rounded-xl bg-slate-950/75 backdrop-blur-md border border-slate-800 text-[11px] text-slate-400">
              {editMode ? t.roomVertexHelp : t.clickNodeHint}
            </div>
          </div>

          {/* 3D Etasjestabel-indikator (når det finnes > 1 etasje) */}
          {floors.length > 1 && (
            <div className="absolute bottom-3 left-3 z-20 flex flex-col-reverse gap-1 bg-slate-950/85 backdrop-blur-md border border-slate-800 rounded-xl p-1.5">
              {floors.map((f) => {
                const active = f.id === activeFloor.id
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setActiveFloorId(f.id)
                      setSelectedRoomId(null)
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold text-left transition cursor-pointer ${
                      active
                        ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                        : 'text-slate-400 hover:text-white border border-transparent'
                    }`}
                  >
                    {f.name}
                  </button>
                )
              })}
            </div>
          )}

          {/* 2D / 3D Viewport */}
          <div
            className="w-full flex items-center justify-center p-4 sm:p-8"
            style={{ height: `${stageHeightPx}px`, perspective: viewMode === '3d' ? '1350px' : 'none' }}
          >
            <div
              ref={planeRef}
              className="relative w-full rounded-2xl border border-cyan-400/25 floorplan-grid-bg transition-transform duration-300 ease-out"
              style={{
                maxWidth: wideCanvas ? '1140px' : '920px',
                maxHeight: `${stageHeightPx - 48}px`,
                aspectRatio: `${aspectRatio}`,
                backgroundColor: 'rgba(11, 18, 32, 0.92)',
                transformStyle: 'preserve-3d',
                transform:
                  viewMode === '3d'
                    ? `rotateX(${tilt}deg) rotateZ(${rotate}deg) scale(${zoom})`
                    : `scale(${zoom2d})`,
                boxShadow:
                  viewMode === '3d'
                    ? '0 40px 80px -20px rgba(0,0,0,0.85), 0 10px 0 0 rgba(15,23,42,0.95), 0 0 40px rgba(34,211,238,0.12)'
                    : '0 20px 50px -20px rgba(0,0,0,0.7)',
              }}
            >
              {/* Importert plantegningsbilde for denne etasjen */}
              {activeFloor.background && (
                <img
                  src={activeFloor.background.dataUrl}
                  alt={activeFloor.background.fileName}
                  draggable={false}
                  className={`absolute inset-0 w-full h-full object-contain rounded-2xl pointer-events-none ${
                    activeFloor.background.blueprintFilter ? 'floorplan-blueprint-filter' : ''
                  }`}
                  style={{ opacity: activeFloor.background.opacity }}
                />
              )}

              {/* SVG Lag 1: Ekte polygon-rom (L-form, rektangel, skråvegger) + Varmeglo + Animerte strømpulser */}
              <svg
                viewBox={`0 0 ${CANVAS_W} ${canvasH}`}
                className="absolute inset-0 w-full h-full overflow-visible"
                style={{ transform: viewMode === '3d' ? 'translateZ(4px)' : 'none' }}
              >
                <defs>
                  <filter id="energyGlow" x="-40%" y="-40%" width="180%" height="180%">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>

                  {showHeatmap &&
                    resolvedNodes.map((r) => {
                      if (!r.isActive) return null
                      return (
                        <radialGradient key={`grad-${r.node.id}`} id={`heat-${r.node.id}`} cx="50%" cy="50%" r="50%">
                          <stop offset="0%" stopColor={r.accentColor} stopOpacity="0.34" />
                          <stop offset="100%" stopColor={r.accentColor} stopOpacity="0" />
                        </radialGradient>
                      )
                    })}
                </defs>

                {/* Polygon-romsoner */}
                {showRooms &&
                  resolvedRooms.map(({ room, areaM2, centroid, watts, wattsPerM2, svgPath }) => {
                    const isRoomSelected = selectedRoomId === room.id
                    const glowColor = watts >= 700 ? '#f59e0b' : watts >= 50 ? '#22d3ee' : room.color
                    const cx = (centroid.x / 100) * CANVAS_W
                    const cy = (centroid.y / 100) * canvasH

                    return (
                      <g key={room.id}>
                        {/* Subtil 3D-veggtykkelse under rommet */}
                        {viewMode === '3d' && (
                          <path
                            d={svgPath}
                            transform="translate(0, 7)"
                            fill="rgba(7, 11, 20, 0.72)"
                            stroke={glowColor}
                            strokeOpacity="0.22"
                            strokeWidth="2"
                          />
                        )}

                        {/* Selve rom-polygonet */}
                        <path
                          d={svgPath}
                          fill={showHeatmap && watts > 0 ? glowColor : '#0f172a'}
                          fillOpacity={
                            isRoomSelected
                              ? 0.24
                              : showHeatmap && watts > 0
                                ? Math.min(0.24, 0.1 + (watts / 1800) * 0.14)
                                : 0.38
                          }
                          stroke={isRoomSelected ? '#38bdf8' : glowColor}
                          strokeOpacity={isRoomSelected ? 1 : watts > 0 ? 0.72 : 0.42}
                          strokeWidth={isRoomSelected ? 2.8 : 1.8}
                          strokeDasharray={isRoomSelected && editMode ? '6 4' : undefined}
                          className={editMode && viewMode === '2d' ? 'cursor-move transition-colors' : 'transition-colors'}
                          onPointerDown={(e) => {
                            if (viewMode !== '2d') return
                            e.stopPropagation()
                            setSelectedRoomId(room.id)
                            setSelectedNodeId(null)
                            if (editMode) {
                              const pt = getPlanePct(e.clientX, e.clientY)
                              if (pt) {
                                draggingRoomRef.current = {
                                  roomId: room.id,
                                  lastPctX: pt.x,
                                  lastPctY: pt.y,
                                }
                              }
                            }
                          }}
                        />

                        {/* Rom-etikett med navn + eksakt m² + W/m² */}
                        <g className="pointer-events-none select-none">
                          <text
                            x={cx}
                            y={cy - (watts > 0 ? 6 : 0)}
                            textAnchor="middle"
                            fill="#cbd5e1"
                            fillOpacity="0.88"
                            fontSize="11.5"
                            fontWeight="700"
                            letterSpacing="0.04em"
                          >
                            {room.name.toUpperCase()}
                          </text>
                          <text
                            x={cx}
                            y={cy + (watts > 0 ? 9 : 14)}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize="11"
                            fontWeight="600"
                            className="tabular-nums"
                          >
                            {formatNumberNb(areaM2, 1, locale)} m²
                            {watts > 0 ? ` · ${formatNumberNb(watts, 0, locale)} W (${formatNumberNb(wattsPerM2, 0, locale)} ${t.wattsPerM2})` : ''}
                          </text>
                        </g>

                        {/* Veggmål + drabar hjørnehåndtak + '+' midtpunkt når rommet redigeres i 2D */}
                        {editMode && viewMode === '2d' && isRoomSelected && (
                          <g>
                            {room.points.map((pt, idx) => {
                              const nextPt = room.points[(idx + 1) % room.points.length]
                              const segLenM = computeSegmentLengthM(
                                pt,
                                nextPt,
                                activeFloor.widthM,
                                activeFloor.heightM
                              )
                              const mx = (((pt.x + nextPt.x) / 2) / 100) * CANVAS_W
                              const my = (((pt.y + nextPt.y) / 2) / 100) * canvasH
                              const vx = (pt.x / 100) * CANVAS_W
                              const vy = (pt.y / 100) * canvasH

                              return (
                                <g key={`edit-${room.id}-${idx}`}>
                                  {/* Vegglengde i meter + klikkbar '+' for å splitte vegg */}
                                  <g
                                    className="cursor-pointer"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      insertRoomVertex(room.id, idx)
                                    }}
                                  >
                                    <rect
                                      x={mx - 24}
                                      y={my - 10}
                                      width="48"
                                      height="20"
                                      rx="6"
                                      fill="#0b1220"
                                      stroke="#38bdf8"
                                      strokeOpacity="0.7"
                                      strokeWidth="1.2"
                                    />
                                    <text
                                      x={mx}
                                      y={my + 3.5}
                                      textAnchor="middle"
                                      fill="#bae6fd"
                                      fontSize="10"
                                      fontWeight="700"
                                      className="tabular-nums"
                                    >
                                      {formatNumberNb(segLenM, 1, locale)}m +
                                    </text>
                                  </g>

                                  {/* Drabart hjørnepunkt (dobbeltklikk fjerner hjørne hvis > 3) */}
                                  <circle
                                    cx={vx}
                                    cy={vy}
                                    r="8"
                                    fill="#ffffff"
                                    stroke="#0284c7"
                                    strokeWidth="3"
                                    className="cursor-grab active:cursor-grabbing"
                                    onPointerDown={(e) => {
                                      e.stopPropagation()
                                      setDraggingVertex({ roomId: room.id, index: idx })
                                    }}
                                    onDoubleClick={(e) => {
                                      e.stopPropagation()
                                      removeRoomVertex(room.id, idx)
                                    }}
                                  />
                                </g>
                              )
                            })}
                          </g>
                        )}
                      </g>
                    )
                  })}

                {/* Varmeglo rundt aktive laster */}
                {showHeatmap &&
                  resolvedNodes.map((r) => {
                    if (!r.isActive) return null
                    const cx = (r.node.x / 100) * CANVAS_W
                    const cy = (r.node.y / 100) * canvasH
                    const radius = r.node.isHub
                      ? 95
                      : Math.max(52, Math.min(135, 52 + ((r.watts ?? 250) / 1000) * 75))
                    return (
                      <circle
                        key={`glow-${r.node.id}`}
                        cx={cx}
                        cy={cy}
                        r={radius}
                        fill={`url(#heat-${r.node.id})`}
                        className="pointer-events-none"
                      />
                    )
                  })}

                {/* Inntakskabel / Stigeledning */}
                {showFlow && (
                  <g className="pointer-events-none">
                    {(() => {
                      const hx = (flowOrigin.x / 100) * CANVAS_W
                      const hy = (flowOrigin.y / 100) * canvasH
                      const d = `M 0 ${hy.toFixed(1)} L ${hx.toFixed(1)} ${hy.toFixed(1)}`
                      return (
                        <>
                          <path d={d} stroke={flowOrigin.color} strokeOpacity="0.28" strokeWidth="4" fill="none" />
                          <path
                            d={d}
                            stroke={flowOrigin.color}
                            strokeWidth="2.5"
                            fill="none"
                            className="energy-flow-dash"
                            style={{ animationDuration: `${gridFeedSpeed}s` }}
                          />
                          <circle r="4.5" fill={flowOrigin.color} filter="url(#energyGlow)">
                            <animateMotion dur={`${gridFeedSpeed}s`} repeatCount="indefinite" path={d} />
                          </circle>
                          {flowOrigin.isVirtualRiser && (
                            <g>
                              <circle cx={hx} cy={hy} r="9" fill="#0b1220" stroke="#22d3ee" strokeWidth="2.5" />
                              <text x={hx + 14} y={hy + 4} fill="#67e8f9" fontSize="10.5" fontWeight="700">
                                {t.riserFeedLabel}
                              </text>
                            </g>
                          )}
                        </>
                      )
                    })()}
                  </g>
                )}

                {/* Animerte strømledninger fra hovedmåler/stigeledning til enheter */}
                {showFlow &&
                  resolvedNodes
                    .filter((r) => !hubNode || r.node.id !== hubNode.node.id)
                    .map((r) => {
                      const x1 = (flowOrigin.x / 100) * CANVAS_W
                      const y1 = (flowOrigin.y / 100) * canvasH
                      const x2 = (r.node.x / 100) * CANVAS_W
                      const y2 = (r.node.y / 100) * canvasH

                      const mx = (x1 + x2) / 2
                      const my = (y1 + y2) / 2
                      const curveOffset = Math.abs(x2 - x1) > Math.abs(y2 - y1) ? -34 : 34
                      const pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${(
                        my + curveOffset
                      ).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`

                      const strokeW = r.watts && r.watts >= 500 ? 3.2 : r.isActive ? 2.2 : 1.3
                      const orbCount = r.watts && r.watts >= 500 ? 3 : r.isActive ? 2 : 0

                      return (
                        <g key={`wire-${r.node.id}`} className="pointer-events-none">
                          <path
                            d={pathD}
                            fill="none"
                            stroke={r.accentColor}
                            strokeOpacity={r.isActive ? 0.25 : 0.14}
                            strokeWidth={strokeW + 2}
                            strokeLinecap="round"
                          />
                          <path
                            d={pathD}
                            fill="none"
                            stroke={r.accentColor}
                            strokeOpacity={r.isActive ? 0.9 : 0.3}
                            strokeWidth={strokeW}
                            strokeDasharray={r.isActive ? undefined : '4 6'}
                            className={r.isActive ? 'energy-flow-dash' : undefined}
                            style={r.isActive ? { animationDuration: `${r.flowSpeedSec}s` } : undefined}
                          />
                          {Array.from({ length: orbCount }).map((_, idx) => (
                            <circle
                              key={idx}
                              r={r.watts && r.watts >= 500 ? 4.8 : 3.6}
                              fill={r.accentColor}
                              filter="url(#energyGlow)"
                            >
                              <animateMotion
                                dur={`${r.flowSpeedSec}s`}
                                begin={`${((r.flowSpeedSec / orbCount) * idx).toFixed(2)}s`}
                                repeatCount="indefinite"
                                path={pathD}
                              />
                            </circle>
                          ))}
                        </g>
                      )
                    })}
              </svg>

              {/* Enhetsnoder (2D markører / 3D energisøyler) */}
              {resolvedNodes.map((r) => {
                const Icon = getNodeIcon(r.node.icon)
                const isSelected = selectedNode?.node.id === r.node.id
                const isDragging = draggingNodeId === r.node.id
                const badgeTitle = useShortNames ? r.shortName : r.node.label

                const updateHoverFromEvent = (e: React.MouseEvent) => {
                  const box = sceneContainerRef.current?.getBoundingClientRect()
                  if (!box) return
                  setHoveredNode({
                    id: r.node.id,
                    x: e.clientX - box.left,
                    y: e.clientY - box.top,
                  })
                }

                return (
                  <div
                    key={r.node.id}
                    className="absolute"
                    style={{
                      left: `${r.node.x}%`,
                      top: `${r.node.y}%`,
                      transformStyle: 'preserve-3d',
                      transform: viewMode === '3d' ? 'translateZ(8px)' : 'none',
                      zIndex: isSelected || isDragging ? 30 : 15,
                    }}
                  >
                    {r.isActive && (
                      <div
                        className="absolute left-0 top-0 w-9 h-9 rounded-full pointer-events-none energy-radar-ring"
                        style={{ border: `2px solid ${r.accentColor}` }}
                      />
                    )}

                    {viewMode === '3d' ? (
                      <div
                        className="relative"
                        style={{
                          transformStyle: 'preserve-3d',
                          transform: `rotateZ(${-rotate}deg) rotateX(${-tilt}deg)`,
                        }}
                      >
                        <div
                          className="absolute left-0 bottom-0 -translate-x-1/2 rounded-full pointer-events-none transition-all duration-500"
                          style={{
                            width: `${Math.round((r.node.isHub ? 13 : r.isActive ? 10 : 6) * r.effectiveScale)}px`,
                            height: `${r.pillarHeightPx}px`,
                            background: `linear-gradient(to top, ${r.accentColor}dd 0%, ${r.accentColor}55 60%, ${r.accentColor}15 100%)`,
                            boxShadow: r.isActive ? `0 0 18px ${r.accentColor}99` : 'none',
                          }}
                        />

                        <button
                          type="button"
                          onMouseEnter={updateHoverFromEvent}
                          onMouseMove={updateHoverFromEvent}
                          onMouseLeave={() => setHoveredNode((cur) => (cur?.id === r.node.id ? null : cur))}
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedNodeId(r.node.id)
                            setSelectedRoomId(null)
                          }}
                          className="absolute left-0 flex flex-col items-center gap-0.5 group cursor-pointer transition-all duration-200 origin-bottom"
                          style={{
                            bottom: `${r.pillarHeightPx - 8}px`,
                            transform: `translateX(-50%) scale(${r.effectiveScale})`,
                          }}
                        >
                          <div
                            className={`w-9 h-9 rounded-full flex items-center justify-center border-2 shadow-xl transition-transform group-hover:scale-110 ${
                              isSelected ? 'scale-110 ring-4 ring-white/25' : ''
                            }`}
                            style={{
                              backgroundColor: '#0b1220',
                              borderColor: r.accentColor,
                              color: r.accentColor,
                              boxShadow: `0 0 16px ${r.accentColor}77`,
                            }}
                          >
                            <Icon className="w-4 h-4" />
                          </div>

                          {showLabels && (
                            <div className="px-1.5 py-0.5 rounded-md bg-slate-950/90 border border-slate-700/80 backdrop-blur-md shadow-xl whitespace-nowrap text-center">
                              <div className="text-[10px] font-semibold text-slate-200 leading-tight">
                                {badgeTitle}
                              </div>
                              <div
                                className="text-[10.5px] font-bold tabular-nums leading-tight"
                                style={{ color: r.accentColor }}
                              >
                                {r.displayMetric}
                              </div>
                            </div>
                          )}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onMouseEnter={updateHoverFromEvent}
                        onMouseMove={updateHoverFromEvent}
                        onMouseLeave={() => setHoveredNode((cur) => (cur?.id === r.node.id ? null : cur))}
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          setSelectedNodeId(r.node.id)
                          setSelectedRoomId(null)
                          if (editMode) setDraggingNodeId(r.node.id)
                        }}
                        style={{
                          transform: `translate(-50%, -50%) scale(${r.effectiveScale})`,
                        }}
                        className={`flex flex-col items-center gap-0.5 group ${
                          editMode ? 'cursor-move' : 'cursor-pointer'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center border-2 shadow-lg transition-transform ${
                            isSelected || isDragging ? 'scale-110 ring-4 ring-white/25' : 'group-hover:scale-110'
                          }`}
                          style={{
                            backgroundColor: '#0b1220',
                            borderColor: r.accentColor,
                            color: r.accentColor,
                            boxShadow: r.isActive ? `0 0 16px ${r.accentColor}77` : 'none',
                          }}
                        >
                          <Icon className="w-4 h-4" />
                        </div>

                        {showLabels && (
                          <div className="px-1.5 py-0.5 rounded-md bg-slate-950/90 border border-slate-700/80 whitespace-nowrap shadow-md">
                            <div className="text-[10px] font-semibold text-slate-200 leading-tight">
                              {badgeTitle}
                            </div>
                            <div
                              className="text-[10.5px] font-bold tabular-nums leading-tight"
                              style={{ color: r.accentColor }}
                            >
                              {r.displayMetric}
                            </div>
                          </div>
                        )}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Flytende Mouseover-tooltip (alltid skarp over både 2D og 3D) */}
          {hoveredNode &&
            (() => {
              const info = resolvedNodes.find((n) => n.node.id === hoveredNode.id)
              if (!info) return null
              const Ico = getNodeIcon(info.node.icon)
              const boxW = sceneContainerRef.current?.clientWidth ?? 900
              const leftPx = Math.max(12, Math.min(boxW - 255, hoveredNode.x + 16))
              const topPx = Math.max(12, hoveredNode.y > 140 ? hoveredNode.y - 118 : hoveredNode.y + 18)

              return (
                <div
                  className="absolute z-50 w-[240px] rounded-xl bg-slate-950/95 border border-slate-700/90 backdrop-blur-md p-3 shadow-2xl pointer-events-none"
                  style={{ left: `${leftPx}px`, top: `${topPx}px` }}
                >
                  <div className="flex items-start gap-2">
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center border shrink-0 mt-0.5"
                      style={{
                        backgroundColor: `${info.accentColor}22`,
                        borderColor: `${info.accentColor}66`,
                        color: info.accentColor,
                      }}
                    >
                      <Ico className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white leading-tight break-words">
                        {info.node.label}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{info.node.entityId}</div>
                    </div>
                  </div>

                  <div className="mt-2 pt-2 border-t border-slate-800 flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold tabular-nums" style={{ color: info.accentColor }}>
                      {info.displayMetric}
                    </span>
                    {info.watts !== null && (
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatNumberNb(info.watts / 1000, 2, locale)} {t.kwhPerHour}
                      </span>
                    )}
                  </div>

                  {(info.roomName || info.subMetric) && (
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      {info.roomName ? (
                        <span className="truncate">
                          {t.hoverRoomPrefix}: <strong className="text-slate-200">{info.roomName}</strong>
                        </span>
                      ) : (
                        <span />
                      )}
                      {info.subMetric && <span className="tabular-nums text-slate-300">{info.subMetric}</span>}
                    </div>
                  )}
                </div>
              )
            })()}
        </div>

        {/* Høyre sidepanel: Rom-editor (m² & form) ELLER Enhetsinspektør + Grunnflate (m²) / 3D-kamera */}
        {!wideCanvas && (
        <div className="xl:col-span-3 flex flex-col gap-4">
          {/* Rom-editor når et rom er valgt */}
          {selectedRoom && selectedRoomInfo && (
            <section className="glass-card rounded-2xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Pentagon className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    {t.roomInspectorTitle}
                  </h3>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 tabular-nums">
                  {t.cornersCount(selectedRoom.points.length)}
                </span>
              </div>

              {/* Romnavn */}
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">{t.roomNameLabel}</label>
                <input
                  type="text"
                  value={selectedRoom.name}
                  onChange={(e) => updateRoomMeta(selectedRoom.id, { name: e.target.value })}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Eksakt Areal (m²) med direkte input + +/- steg */}
              <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{t.roomAreaLabel}</span>
                  <span className="text-lg font-bold text-cyan-300 tabular-nums">
                    {formatNumberNb(selectedRoomInfo.areaM2, 1, locale)} m²
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scaleRoomToArea(selectedRoom.id, Math.max(1, selectedRoomInfo.areaM2 - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-slate-500 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="250"
                    value={Number(selectedRoomInfo.areaM2.toFixed(1))}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value)
                      if (Number.isFinite(val) && val >= 1) scaleRoomToArea(selectedRoom.id, val)
                    }}
                    className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-center text-white font-semibold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => scaleRoomToArea(selectedRoom.id, selectedRoomInfo.areaM2 + 1)}
                    className="w-8 h-8 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-slate-500 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Bredde (m) og Dybde (m) */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-0.5">{t.roomWidthLabel}</label>
                    <input
                      type="number"
                      step="0.2"
                      min="0.8"
                      max={activeFloor.widthM}
                      value={Number(selectedRoomInfo.bounds.widthM.toFixed(1))}
                      onChange={(e) => {
                        const v = Number.parseFloat(e.target.value)
                        if (Number.isFinite(v) && v >= 0.8) scaleRoomDimensions(selectedRoom.id, v, null)
                      }}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-0.5">{t.roomDepthLabel}</label>
                    <input
                      type="number"
                      step="0.2"
                      min="0.8"
                      max={activeFloor.heightM}
                      value={Number(selectedRoomInfo.bounds.heightM.toFixed(1))}
                      onChange={(e) => {
                        const v = Number.parseFloat(e.target.value)
                        if (Number.isFinite(v) && v >= 0.8) scaleRoomDimensions(selectedRoom.id, null, v)
                      }}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-white tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Grunnform-maler */}
              <div>
                <label className="text-[11px] text-slate-400 block mb-1.5">{t.roomShapeLabel}</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'rect', label: t.shapeRect },
                      { id: 'l_shape', label: t.shapeL },
                      { id: 't_shape', label: t.shapeT },
                      { id: 'angled', label: t.shapeAngled },
                    ] as Array<{ id: RoomShapePreset; label: string }>
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setRoomShapePreset(selectedRoom.id, preset.id)}
                      className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/45 text-[11px] font-medium text-slate-200 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fargevelger */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1.5">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateRoomMeta(selectedRoom.id, { color: c })}
                      className={`w-5 h-5 rounded-full cursor-pointer transition ${
                        selectedRoom.color === c ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    removeRoom(selectedRoom.id)
                    setSelectedRoomId(null)
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-semibold flex items-center gap-1 hover:bg-rose-500/25 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  {t.deleteRoomBtn}
                </button>
              </div>
            </section>
          )}

          {/* Live Enhetsinspektør (når en enhet er valgt) */}
          {selectedNode && !selectedRoom && (
            <section className="glass-card rounded-2xl p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center border shrink-0"
                  style={{
                    backgroundColor: `${selectedNode.accentColor}1f`,
                    borderColor: `${selectedNode.accentColor}55`,
                    color: selectedNode.accentColor,
                  }}
                >
                  {(() => {
                    const Ico = getNodeIcon(selectedNode.node.icon)
                    return <Ico className="w-4 h-4" />
                  })()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">{selectedNode.node.label}</h3>
                  <p className="text-[10px] text-slate-500 truncate">{selectedNode.node.entityId}</p>
                </div>
              </div>

              {selectedNode.node.isHub && (
                <span className="inline-flex self-start px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-[10px] font-semibold">
                  {t.mapHubBadge}
                </span>
              )}

              <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-white tabular-nums">
                  {selectedNode.displayMetric}
                </span>
                {selectedNode.subMetric && (
                  <span className="text-xs font-medium text-slate-400 tabular-nums">
                    {selectedNode.subMetric}
                  </span>
                )}
              </div>

              {/* Individuell størrelse og kortnavn for valgt enhet */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-3 flex flex-col gap-2.5 text-xs">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">{t.shortLabelField}</label>
                  <input
                    type="text"
                    maxLength={14}
                    value={selectedNode.node.shortLabel ?? selectedNode.shortName}
                    onChange={(e) =>
                      updateNode(selectedNode.node.id, { shortLabel: e.target.value })
                    }
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>{t.deviceSizeNode}</span>
                    <span className="text-cyan-300 font-semibold">
                      {Math.round((selectedNode.node.scale ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={selectedNode.node.scale ?? 1}
                    onChange={(e) =>
                      updateNode(selectedNode.node.id, { scale: Number(e.target.value) })
                    }
                    className="accent-cyan-400"
                  />
                </label>
              </div>

              {selectedNode.controlEntity && selectedNode.controlEntity.entity_id.startsWith('climate.') && (
                <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">
                      {t.roomLabel}:{' '}
                      <strong className="text-slate-200 tabular-nums">
                        {formatNumberNb(
                          typeof selectedNode.controlEntity.attributes.current_temperature === 'number'
                            ? selectedNode.controlEntity.attributes.current_temperature
                            : null,
                          1,
                          locale
                        )}{' '}
                        °C
                      </strong>
                    </span>
                    <button
                      type="button"
                      disabled={serviceBusy === selectedNode.controlEntity.entity_id || !canControl(selectedNode.controlEntity.entity_id)}
                      onClick={() =>
                        onCallService(
                          'climate',
                          'set_hvac_mode',
                          { hvac_mode: selectedNode.controlEntity!.state === 'off' ? 'heat' : 'off' },
                          selectedNode.controlEntity!.entity_id
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1 cursor-pointer ${
                        selectedNode.controlEntity.state !== 'off'
                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      {selectedNode.controlEntity.state !== 'off' ? t.on : t.off}
                    </button>
                  </div>

                  {typeof selectedNode.controlEntity.attributes.temperature === 'number' && (
                    <div className="flex items-center justify-between gap-2 bg-slate-950/70 rounded-lg p-1.5 border border-slate-800">
                      <button
                        type="button"
                        disabled={!canControl(selectedNode.controlEntity.entity_id)}
                        onClick={() =>
                          onCallService(
                            'climate',
                            'set_temperature',
                            { temperature: Number(selectedNode.controlEntity!.attributes.temperature) - 0.5 },
                            selectedNode.controlEntity!.entity_id
                          )
                        }
                        className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-200 hover:border-slate-500 cursor-pointer disabled:opacity-40"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-sm font-bold text-white tabular-nums">
                        {formatNumberNb(Number(selectedNode.controlEntity.attributes.temperature), 1, locale)} °C
                      </span>
                      <button
                        type="button"
                        disabled={!canControl(selectedNode.controlEntity.entity_id)}
                        onClick={() =>
                          onCallService(
                            'climate',
                            'set_temperature',
                            { temperature: Number(selectedNode.controlEntity!.attributes.temperature) + 0.5 },
                            selectedNode.controlEntity!.entity_id
                          )
                        }
                        className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-200 hover:border-slate-500 cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {selectedNode.controlEntity &&
                /^(switch|light|input_boolean)\./.test(selectedNode.controlEntity.entity_id) && (
                  <button
                    type="button"
                    disabled={serviceBusy === selectedNode.controlEntity.entity_id || !canControl(selectedNode.controlEntity.entity_id)}
                    onClick={() =>
                      onCallService(
                        selectedNode.controlEntity!.entity_id.split('.')[0],
                        'toggle',
                        {},
                        selectedNode.controlEntity!.entity_id
                      )
                    }
                    className="w-full py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-cyan-500/25 cursor-pointer disabled:opacity-40"
                  >
                    <Power className="w-3.5 h-3.5" />
                    {selectedNode.controlEntity.state === 'on' ? t.turnOffInHa : t.turnOnInHa}
                  </button>
                )}

              {editMode && !selectedNode.node.isHub && (
                <button
                  type="button"
                  onClick={() => {
                    removeNode(selectedNode.node.id)
                    setSelectedNodeId(hubNode?.node.id ?? null)
                  }}
                  className="w-full py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-rose-500/25 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.removeNodeBtn}
                </button>
              )}
            </section>
          )}

          {/* Grunnflate (m² og ytre mål) alltid tilgjengelig */}
          <FootprintControlCard
            floor={activeFloor}
            floorCount={floors.length}
            onScaleAreaM2={scaleFloorFootprintM2}
            onSetDimensions={setActiveFloorScale}
            onDeleteFloor={() => {
              deleteFloor(activeFloor.id)
              setSelectedRoomId(null)
            }}
          />

          {/* 3D-kamerakontroller */}
          {viewMode === '3d' && (
            <section className="glass-card rounded-2xl p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {t.cameraTitle}
                </h3>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTilt(54)
                    setRotate(-28)
                    setZoom(0.92)
                  }}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
                >
                  {t.presetIso}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTilt(65)
                    setRotate(-14)
                    setZoom(0.98)
                  }}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
                >
                  {t.presetLow}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTilt(28)
                    setRotate(0)
                    setZoom(0.95)
                  }}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
                >
                  {t.presetTop}
                </button>
              </div>

              <div className="flex flex-col gap-2 text-xs">
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-slate-400 tabular-nums">
                    <span>{t.cameraTilt}</span>
                    <span>{tilt}°</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={68}
                    value={tilt}
                    onChange={(e) => setTilt(Number(e.target.value))}
                    className="accent-cyan-400"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-slate-400 tabular-nums">
                    <span>{t.cameraRotate}</span>
                    <span>{rotate}°</span>
                  </div>
                  <input
                    type="range"
                    min={-75}
                    max={75}
                    value={rotate}
                    onChange={(e) => setRotate(Number(e.target.value))}
                    className="accent-cyan-400"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-slate-400 tabular-nums">
                    <span>{t.cameraZoom}</span>
                    <span>{Math.round(zoom * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.65}
                    step={0.02}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="accent-cyan-400"
                  />
                </label>
              </div>
            </section>
          )}

          {/* Innstillinger for importert plantegningsbilde */}
          {activeFloor.background && (
            <section className="glass-card rounded-2xl p-4 flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200 truncate">
                  {activeFloor.background.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => setBackground(null)}
                  className="text-rose-400 hover:text-rose-300 text-[11px] cursor-pointer shrink-0"
                >
                  {t.removeBgImage}
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-slate-400 tabular-nums">
                  <span>{t.bgOpacity}</span>
                  <span>{Math.round(activeFloor.background.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={activeFloor.background.opacity}
                  onChange={(e) => updateBackground({ opacity: Number(e.target.value) })}
                  className="accent-cyan-400"
                />
              </label>

              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeFloor.background.blueprintFilter}
                  onChange={(e) => updateBackground({ blueprintFilter: e.target.checked })}
                  className="accent-cyan-400"
                />
                <span>{t.bgBlueprint}</span>
              </label>
            </section>
          )}
        </div>
        )}
        </div>
      )}

      <AddFloorplanNodeModal
        open={addNodeOpen}
        onClose={() => setAddNodeOpen(false)}
        states={states}
        onAdd={(node) => {
          const newId = addNode(node)
          setSelectedNodeId(newId)
          setSelectedRoomId(null)
          setEditMode(true)
          setViewMode('2d')
        }}
      />
    </div>
  )
}
