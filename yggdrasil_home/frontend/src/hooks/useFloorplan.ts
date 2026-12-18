import { useCallback, useEffect, useRef, useState } from 'react'
import { HA_ENTITIES } from '../config/haEntities'
import { fetchSharedState, pushSharedState } from '../services/serverSync'
import type {
  FloorplanBackground,
  FloorplanFloor,
  FloorplanNode,
  FloorplanRoom,
  FloorplanState,
  RoofConfig,
} from '../types/floorplan'
import {
  clampPct,
  createShapePresetPoints,
  rectToPolygon,
  scalePolygonDimensionsM,
  scalePolygonToAreaM2,
  type Point2D,
  type RoomShapePreset,
} from '../utils/geometry'

const FLOORPLAN_STORAGE_KEY = 'strom_dashboard_floorplan_v2'
const LEGACY_STORAGE_KEY = 'strom_dashboard_floorplan_v1'

const DEFAULT_ROOF: RoofConfig = {
  type: 'gable',
  pitchDeg: 26,
  direction: 0,
  heightOffsetPx: 56,
}

function normalizeRoof(raw: unknown): RoofConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_ROOF
  const r = raw as Partial<RoofConfig>
  const validTypes = new Set(['gable', 'shed', 'flat', 'hip', 'none'])
  const type = typeof r.type === 'string' && validTypes.has(r.type) ? r.type : DEFAULT_ROOF.type
  const pitchDeg =
    typeof r.pitchDeg === 'number' && r.pitchDeg >= 5 && r.pitchDeg <= 48
      ? r.pitchDeg
      : DEFAULT_ROOF.pitchDeg
  const direction =
    r.direction === 0 || r.direction === 1 || r.direction === 2 || r.direction === 3
      ? r.direction
      : DEFAULT_ROOF.direction
  const heightOffsetPx =
    typeof r.heightOffsetPx === 'number' && r.heightOffsetPx >= 15 && r.heightOffsetPx <= 150
      ? r.heightOffsetPx
      : DEFAULT_ROOF.heightOffsetPx
  return { type, pitchDeg, direction, heightOffsetPx }
}

const ROOM_COLORS = ['#22d3ee', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#3b82f6']

/**
 * Redigerbar start-plantegning med 2 etasjer basert på rommene og enhetene i ha-oppsett.md.
 * Inkluderer eksempler på både rektangulære og L-formede rom med eksakte m²-mål.
 */
export function createBlankFloorplan(): FloorplanState {
  return {
    floors: [
      {
        id: 'floor-1',
        name: '1. etasje',
        widthM: 12.0,
        heightM: 7.5,
        rooms: [],
        nodes: [],
        background: null,
        showStarterRoomsOverImage: true,
      },
    ],
    activeFloorId: 'floor-1',
    globalNodeScale: 0.88,
    roof: DEFAULT_ROOF,
  }
}

export function resetStoredFloorplanPreset(kind: 'blank' | 'demo') {
  const next = kind === 'blank' ? createBlankFloorplan() : createStarterFloorplan()
  try {
    localStorage.setItem(FLOORPLAN_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
  void pushSharedState({ floorplan: next })
}

export function createStarterFloorplan(): FloorplanState {
  const floor1: FloorplanFloor = {
    id: 'floor-1',
    name: '1. etasje',
    widthM: 12.0,
    heightM: 7.44,
    rooms: [
      {
        id: 'gang-ytre',
        name: 'Gang ytre (Sikringsskap)',
        points: rectToPolygon(4, 8, 25, 38),
        color: '#22d3ee',
      },
      {
        id: 'tv-rom',
        name: 'TV-rom',
        points: rectToPolygon(31, 8, 34, 42),
        color: '#f59e0b',
      },
      {
        id: 'stue',
        name: 'Stue',
        // L-formet stue som demonstrerer faktisk romform
        points: [
          { x: 67, y: 8 },
          { x: 96, y: 8 },
          { x: 96, y: 60 },
          { x: 76, y: 60 },
          { x: 76, y: 46 },
          { x: 67, y: 46 },
        ],
        color: '#10b981',
      },
      {
        id: 'pc-rom',
        name: 'PC-rom',
        points: rectToPolygon(4, 49, 25, 43),
        color: '#8b5cf6',
      },
      {
        id: 'kjokken',
        name: 'Kjøkken / Spisestue',
        points: rectToPolygon(31, 53, 34, 39),
        color: '#14b8a6',
      },
      {
        id: 'teknisk',
        name: 'Bad / VVB',
        points: rectToPolygon(67, 63, 29, 29),
        color: '#3b82f6',
      },
    ],
    nodes: [
      {
        id: 'node-eva-hub',
        label: 'Eva HAN Hovedmåler',
        shortLabel: 'Eva HAN',
        scale: 1.05,
        entityId: HA_ENTITIES.totalPower,
        icon: 'meter',
        isHub: true,
        x: 11,
        y: 20,
      },
      {
        id: 'node-namron-plug',
        label: 'Namron 16A Smartplugg',
        shortLabel: 'Plugg',
        scale: 0.85,
        entityId: 'sensor.gang_ytre_namron_as_4512766_effekt',
        icon: 'plug',
        x: 24,
        y: 34,
      },
      {
        id: 'node-tv-ovn',
        label: 'Panelovn TV-rom',
        shortLabel: 'TV-ovn',
        scale: 1.0,
        entityId: HA_ENTITIES.tvRoomPower,
        linkedControlEntityId: HA_ENTITIES.tvRoomClimate,
        icon: 'heater',
        x: 49,
        y: 28,
      },
      {
        id: 'node-sikringsskap-temp',
        label: 'Sikringsskap Temp',
        shortLabel: 'Skap °C',
        scale: 0.8,
        entityId: HA_ENTITIES.cabinetTemp,
        icon: 'thermostat',
        x: 12,
        y: 42,
      },
    ],
    background: null,
    showStarterRoomsOverImage: true,
  }

  const floor2: FloorplanFloor = {
    id: 'floor-2',
    name: '2. etasje',
    widthM: 12.0,
    heightM: 7.44,
    rooms: [
      {
        id: 'gang-2etg',
        name: 'Trapperom / Gang',
        points: rectToPolygon(4, 8, 25, 40),
        color: '#22d3ee',
      },
      {
        id: 'soverom',
        name: 'Soverom',
        points: rectToPolygon(31, 8, 36, 46),
        color: '#ec4899',
      },
      {
        id: 'soverom-2',
        name: 'Gjesterom / Kontor',
        points: rectToPolygon(69, 8, 27, 46),
        color: '#8b5cf6',
      },
      {
        id: 'loftstue',
        name: 'Loftstue',
        points: [
          { x: 4, y: 51 },
          { x: 67, y: 51 },
          { x: 67, y: 92 },
          { x: 31, y: 92 },
          { x: 31, y: 78 },
          { x: 4, y: 78 },
        ],
        color: '#10b981',
      },
      {
        id: 'bad-2etg',
        name: 'Bad 2. etg',
        points: rectToPolygon(69, 57, 27, 35),
        color: '#3b82f6',
      },
    ],
    nodes: [
      {
        id: 'node-soverom-ovn',
        label: 'Panel Heater Pro',
        shortLabel: 'Sov-ovn',
        scale: 0.95,
        entityId: 'climate.soverom_panel_heater_pro',
        linkedControlEntityId: 'climate.soverom_panel_heater_pro',
        icon: 'heater',
        x: 49,
        y: 30,
      },
    ],
    background: null,
    showStarterRoomsOverImage: true,
  }

  return {
    floors: [floor1, floor2],
    activeFloorId: floor1.id,
    globalNodeScale: 0.88,
    roof: DEFAULT_ROOF,
  }
}

interface LegacyRoom {
  id: string
  name: string
  x?: number
  y?: number
  w?: number
  h?: number
  points?: Point2D[]
  color?: string
}

function normalizeRoom(r: LegacyRoom, idx: number): FloorplanRoom {
  if (Array.isArray(r.points) && r.points.length >= 3) {
    return {
      id: r.id || `room-${idx}`,
      name: r.name || 'Rom',
      points: r.points,
      color: r.color || ROOM_COLORS[idx % ROOM_COLORS.length],
    }
  }
  return {
    id: r.id || `room-${idx}`,
    name: r.name || 'Rom',
    points: rectToPolygon(r.x ?? 10, r.y ?? 10, r.w ?? 25, r.h ?? 25),
    color: r.color || ROOM_COLORS[idx % ROOM_COLORS.length],
  }
}

function parseAnyFloorplanJson(raw: unknown): FloorplanState | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>

  // V2 fleretasjes format
  if (Array.isArray(obj.floors) && obj.floors.length > 0) {
    const floors: FloorplanFloor[] = obj.floors.map((f, idx) => {
      const ff = f as Record<string, unknown>
      const rooms = Array.isArray(ff.rooms)
        ? ff.rooms.map((r, rIdx) => normalizeRoom(r as LegacyRoom, rIdx))
        : []
      const nodes = Array.isArray(ff.nodes) ? (ff.nodes as FloorplanNode[]) : []
      return {
        id: typeof ff.id === 'string' ? ff.id : `floor-${idx + 1}`,
        name: typeof ff.name === 'string' ? ff.name : `${idx + 1}. etasje`,
        widthM: typeof ff.widthM === 'number' && ff.widthM > 1 ? ff.widthM : 12.0,
        heightM: typeof ff.heightM === 'number' && ff.heightM > 1 ? ff.heightM : 7.44,
        rooms,
        nodes,
        background: (ff.background as FloorplanBackground | null) ?? null,
        showStarterRoomsOverImage:
          typeof ff.showStarterRoomsOverImage === 'boolean' ? ff.showStarterRoomsOverImage : true,
      }
    })
    const activeId =
      typeof obj.activeFloorId === 'string' && floors.some((f) => f.id === obj.activeFloorId)
        ? obj.activeFloorId
        : floors[0].id
    const globalNodeScale =
      typeof obj.globalNodeScale === 'number' && obj.globalNodeScale >= 0.5 && obj.globalNodeScale <= 1.6
        ? obj.globalNodeScale
        : 0.88
    return { floors, activeFloorId: activeId, globalNodeScale, roof: normalizeRoof(obj.roof) }
  }

  // V1 enkeltetasje bakoverkompatibilitet
  if (Array.isArray(obj.rooms) && Array.isArray(obj.nodes)) {
    const floor: FloorplanFloor = {
      id: 'floor-1',
      name: '1. etasje',
      widthM: 12.0,
      heightM: 7.44,
      rooms: (obj.rooms as LegacyRoom[]).map((r, idx) => normalizeRoom(r, idx)),
      nodes: obj.nodes as FloorplanNode[],
      background: (obj.background as FloorplanBackground | null) ?? null,
      showStarterRoomsOverImage:
        typeof obj.showStarterRoomsOverImage === 'boolean' ? obj.showStarterRoomsOverImage : true,
    }
    return { floors: [floor], activeFloorId: floor.id, globalNodeScale: 0.88, roof: DEFAULT_ROOF }
  }

  return null
}

function loadFloorplan(): FloorplanState {
  try {
    const rawV2 = localStorage.getItem(FLOORPLAN_STORAGE_KEY)
    if (rawV2) {
      const parsed = parseAnyFloorplanJson(JSON.parse(rawV2))
      if (parsed) return parsed
    }
    const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (rawV1) {
      const parsed = parseAnyFloorplanJson(JSON.parse(rawV1))
      if (parsed) return parsed
    }
  } catch {
    // fallback til starter
  }
  return createStarterFloorplan()
}

export function useFloorplan() {
  const [state, setState] = useState<FloorplanState>(loadFloorplan)
  const hydratedFromServerRef = useRef(false)
  const skipNextPushRef = useRef(false)

  // Hent sentralt lagret 3D-hus / etasjer / rom fra HAOS-server ved oppstart
  useEffect(() => {
    void fetchSharedState().then((shared) => {
      hydratedFromServerRef.current = true
      if (shared?.floorplan) {
        const parsed = parseAnyFloorplanJson(shared.floorplan)
        if (parsed) {
          skipNextPushRef.current = true
          setState(parsed)
        }
      }
    })
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(FLOORPLAN_STORAGE_KEY, JSON.stringify(state))
    } catch {
      try {
        const stripped: FloorplanState = {
          ...state,
          floors: state.floors.map((f) => ({ ...f, background: null })),
        }
        localStorage.setItem(FLOORPLAN_STORAGE_KEY, JSON.stringify(stripped))
      } catch {
        // ignore
      }
    }

    if (!hydratedFromServerRef.current) return
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false
      return
    }
    const timer = window.setTimeout(() => {
      void pushSharedState({ floorplan: state })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [state])

  const activeFloor =
    state.floors.find((f) => f.id === state.activeFloorId) ?? state.floors[0]

  const updateActiveFloor = useCallback((updater: (floor: FloorplanFloor) => FloorplanFloor) => {
    setState((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => (f.id === prev.activeFloorId ? updater(f) : f)),
    }))
  }, [])

  // --- Etasjehåndtering ---
  const setActiveFloorId = useCallback((floorId: string) => {
    setState((prev) => ({ ...prev, activeFloorId: floorId }))
  }, [])

  const addFloor = useCallback((name: string, widthM = 12.0, heightM = 7.44) => {
    const id = `floor-${Date.now().toString(36)}`
    const nextFloor: FloorplanFloor = {
      id,
      name: name.trim() || 'Ny etasje',
      widthM: Math.max(2, Math.min(60, widthM)),
      heightM: Math.max(2, Math.min(40, heightM)),
      rooms: [
        {
          id: `room-${Date.now().toString(36)}`,
          name: 'Hovedrom',
          points: rectToPolygon(15, 16, 40, 48),
          color: '#22d3ee',
        },
      ],
      nodes: [],
      background: null,
      showStarterRoomsOverImage: true,
    }
    setState((prev) => ({
      ...prev,
      floors: [...prev.floors, nextFloor],
      activeFloorId: id,
    }))
    return id
  }, [])

  const renameActiveFloor = useCallback(
    (name: string) => {
      updateActiveFloor((f) => ({ ...f, name: name.trim() || f.name }))
    },
    [updateActiveFloor]
  )

  const setActiveFloorScale = useCallback(
    (widthM: number, heightM: number, keepRoomM2 = false, applyAllFloors = false) => {
      const nextW = Math.max(3, Math.min(60, Number(widthM.toFixed(2))))
      const nextH = Math.max(3, Math.min(45, Number(heightM.toFixed(2))))

      const rescaleFloor = (f: FloorplanFloor): FloorplanFloor => {
        if (!keepRoomM2) {
          return { ...f, widthM: nextW, heightM: nextH }
        }
        const rx = f.widthM / nextW
        const ry = f.heightM / nextH
        const rescalePt = (v: number, ratio: number) =>
          Math.max(1, Math.min(99, Number((50 + (v - 50) * ratio).toFixed(2))))

        return {
          ...f,
          widthM: nextW,
          heightM: nextH,
          rooms: f.rooms.map((r) => ({
            ...r,
            points: r.points.map((p) => ({
              x: rescalePt(p.x, rx),
              y: rescalePt(p.y, ry),
            })),
          })),
          nodes: f.nodes.map((n) => ({
            ...n,
            x: rescalePt(n.x, rx),
            y: rescalePt(n.y, ry),
          })),
        }
      }

      setState((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          applyAllFloors || f.id === prev.activeFloorId ? rescaleFloor(f) : f
        ),
      }))
    },
    []
  )

  const scaleFloorFootprintM2 = useCallback(
    (targetAreaM2: number, keepRoomM2 = false, applyAllFloors = false) => {
      const clampedArea = Math.max(12, Math.min(500, targetAreaM2))
      setState((prev) => {
        const curFloor = prev.floors.find((f) => f.id === prev.activeFloorId) ?? prev.floors[0]
        if (!curFloor) return prev
        const curArea = Math.max(1, curFloor.widthM * curFloor.heightM)
        const factor = Math.sqrt(clampedArea / curArea)
        const nextW = Math.max(3, Math.min(60, Number((curFloor.widthM * factor).toFixed(2))))
        const nextH = Math.max(3, Math.min(45, Number((curFloor.heightM * factor).toFixed(2))))

        const rescaleFloor = (f: FloorplanFloor): FloorplanFloor => {
          if (!keepRoomM2) {
            return { ...f, widthM: nextW, heightM: nextH }
          }
          const rx = f.widthM / nextW
          const ry = f.heightM / nextH
          const rescalePt = (v: number, ratio: number) =>
            Math.max(1, Math.min(99, Number((50 + (v - 50) * ratio).toFixed(2))))
          return {
            ...f,
            widthM: nextW,
            heightM: nextH,
            rooms: f.rooms.map((r) => ({
              ...r,
              points: r.points.map((p) => ({
                x: rescalePt(p.x, rx),
                y: rescalePt(p.y, ry),
              })),
            })),
            nodes: f.nodes.map((n) => ({
              ...n,
              x: rescalePt(n.x, rx),
              y: rescalePt(n.y, ry),
            })),
          }
        }

        return {
          ...prev,
          floors: prev.floors.map((f) =>
            applyAllFloors || f.id === prev.activeFloorId ? rescaleFloor(f) : f
          ),
        }
      })
    },
    []
  )

  const deleteFloor = useCallback((floorId: string) => {
    setState((prev) => {
      if (prev.floors.length <= 1) return prev
      const remaining = prev.floors.filter((f) => f.id !== floorId)
      return {
        ...prev,
        floors: remaining,
        activeFloorId: prev.activeFloorId === floorId ? remaining[0].id : prev.activeFloorId,
      }
    })
  }, [])

  const setGlobalNodeScale = useCallback((scale: number) => {
    const clamped = Math.max(0.55, Math.min(1.45, Number(scale.toFixed(2))))
    setState((prev) => ({ ...prev, globalNodeScale: clamped }))
  }, [])

  const updateRoof = useCallback((patch: Partial<RoofConfig>) => {
    setState((prev) => ({
      ...prev,
      roof: { ...prev.roof, ...patch },
    }))
  }, [])

  // --- Noder på aktiv etasje ---
  const moveNode = useCallback(
    (nodeId: string, x: number, y: number) => {
      const cx = Math.max(2, Math.min(98, Number(x.toFixed(2))))
      const cy = Math.max(2, Math.min(98, Number(y.toFixed(2))))
      updateActiveFloor((f) => ({
        ...f,
        nodes: f.nodes.map((n) => (n.id === nodeId ? { ...n, x: cx, y: cy } : n)),
      }))
    },
    [updateActiveFloor]
  )

  const updateNode = useCallback(
    (nodeId: string, patch: Partial<Pick<FloorplanNode, 'label' | 'shortLabel' | 'scale'>>) => {
      updateActiveFloor((f) => ({
        ...f,
        nodes: f.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      }))
    },
    [updateActiveFloor]
  )

  const addNode = useCallback(
    (node: Omit<FloorplanNode, 'id'>) => {
      const id = `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
      updateActiveFloor((f) => ({ ...f, nodes: [...f.nodes, { ...node, id }] }))
      return id
    },
    [updateActiveFloor]
  )

  const removeNode = useCallback(
    (nodeId: string) => {
      updateActiveFloor((f) => ({ ...f, nodes: f.nodes.filter((n) => n.id !== nodeId) }))
    },
    [updateActiveFloor]
  )

  // --- Rom & Polygon-redigering på aktiv etasje ---
  const addRoom = useCallback(
    (name: string, preset: RoomShapePreset = 'rect') => {
      const id = `room-${Date.now().toString(36)}`
      updateActiveFloor((f) => ({
        ...f,
        rooms: [
          ...f.rooms,
          {
            id,
            name: name.trim() || 'Nytt rom',
            points: createShapePresetPoints(preset, 50, 50, 26, 30),
            color: ROOM_COLORS[f.rooms.length % ROOM_COLORS.length],
          },
        ],
      }))
      return id
    },
    [updateActiveFloor]
  )

  const updateRoomMeta = useCallback(
    (roomId: string, patch: Partial<Pick<FloorplanRoom, 'name' | 'color'>>) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
      }))
    },
    [updateActiveFloor]
  )

  const setRoomShapePreset = useCallback(
    (roomId: string, preset: RoomShapePreset) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId) return r
          const xs = r.points.map((p) => p.x)
          const ys = r.points.map((p) => p.y)
          const minX = Math.min(...xs)
          const maxX = Math.max(...xs)
          const minY = Math.min(...ys)
          const maxY = Math.max(...ys)
          const cx = (minX + maxX) / 2
          const cy = (minY + maxY) / 2
          const w = Math.max(12, maxX - minX)
          const h = Math.max(14, maxY - minY)
          return { ...r, points: createShapePresetPoints(preset, cx, cy, w, h) }
        }),
      }))
    },
    [updateActiveFloor]
  )

  const moveRoomVertex = useCallback(
    (roomId: string, vertexIndex: number, x: number, y: number) => {
      const cx = clampPct(x)
      const cy = clampPct(y)
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId) return r
          const next = r.points.map((p, i) => (i === vertexIndex ? { x: cx, y: cy } : p))
          return { ...r, points: next }
        }),
      }))
    },
    [updateActiveFloor]
  )

  const translateRoom = useCallback(
    (roomId: string, dx: number, dy: number) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId) return r
          // Sjekk grenser så formen ikke klemmes flat mot kanten
          let clampedDx = dx
          let clampedDy = dy
          for (const p of r.points) {
            if (p.x + clampedDx < 1) clampedDx = 1 - p.x
            if (p.x + clampedDx > 99) clampedDx = 99 - p.x
            if (p.y + clampedDy < 1) clampedDy = 1 - p.y
            if (p.y + clampedDy > 99) clampedDy = 99 - p.y
          }
          return {
            ...r,
            points: r.points.map((p) => ({
              x: Number((p.x + clampedDx).toFixed(2)),
              y: Number((p.y + clampedDy).toFixed(2)),
            })),
          }
        }),
      }))
    },
    [updateActiveFloor]
  )

  const insertRoomVertex = useCallback(
    (roomId: string, afterIndex: number) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId) return r
          const a = r.points[afterIndex]
          const b = r.points[(afterIndex + 1) % r.points.length]
          const mid: Point2D = {
            x: Number(((a.x + b.x) / 2).toFixed(2)),
            y: Number(((a.y + b.y) / 2).toFixed(2)),
          }
          const next = [...r.points]
          next.splice(afterIndex + 1, 0, mid)
          return { ...r, points: next }
        }),
      }))
    },
    [updateActiveFloor]
  )

  const removeRoomVertex = useCallback(
    (roomId: string, vertexIndex: number) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId || r.points.length <= 3) return r
          return { ...r, points: r.points.filter((_, i) => i !== vertexIndex) }
        }),
      }))
    },
    [updateActiveFloor]
  )

  const scaleRoomToArea = useCallback(
    (roomId: string, targetM2: number) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) =>
          r.id === roomId
            ? { ...r, points: scalePolygonToAreaM2(r.points, targetM2, f.widthM, f.heightM) }
            : r
        ),
      }))
    },
    [updateActiveFloor]
  )

  const scaleRoomDimensions = useCallback(
    (roomId: string, widthM: number | null, heightM: number | null) => {
      updateActiveFloor((f) => ({
        ...f,
        rooms: f.rooms.map((r) =>
          r.id === roomId
            ? { ...r, points: scalePolygonDimensionsM(r.points, widthM, heightM, f.widthM, f.heightM) }
            : r
        ),
      }))
    },
    [updateActiveFloor]
  )

  const removeRoom = useCallback(
    (roomId: string) => {
      updateActiveFloor((f) => ({ ...f, rooms: f.rooms.filter((r) => r.id !== roomId) }))
    },
    [updateActiveFloor]
  )

  // --- Bakgrunn på aktiv etasje ---
  const setBackground = useCallback(
    (bg: FloorplanBackground | null) => {
      updateActiveFloor((f) => ({
        ...f,
        background: bg,
        showStarterRoomsOverImage: bg ? false : true,
      }))
    },
    [updateActiveFloor]
  )

  const updateBackground = useCallback(
    (patch: Partial<FloorplanBackground>) => {
      updateActiveFloor((f) =>
        f.background ? { ...f, background: { ...f.background, ...patch } } : f
      )
    },
    [updateActiveFloor]
  )

  const toggleShowRooms = useCallback(() => {
    updateActiveFloor((f) => ({ ...f, showStarterRoomsOverImage: !f.showStarterRoomsOverImage }))
  }, [updateActiveFloor])

  const resetFloorplan = useCallback(() => {
    setState(createStarterFloorplan())
  }, [])

  const exportJson = useCallback(() => JSON.stringify(state, null, 2), [state])

  const importJson = useCallback((rawJson: string): { ok: boolean; error?: string } => {
    try {
      const parsed = parseAnyFloorplanJson(JSON.parse(rawJson))
      if (!parsed) return { ok: false, error: 'Ugyldig kartfil (mangler etasjer/rom/noder).' }
      setState(parsed)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Kunne ikke lese JSON-filen.' }
    }
  }, [])

  return {
    floors: state.floors,
    activeFloor,
    globalNodeScale: state.globalNodeScale,
    roof: state.roof,
    setActiveFloorId,
    setGlobalNodeScale,
    updateRoof,
    addFloor,
    renameActiveFloor,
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
    exportJson,
    importJson,
  }
}
