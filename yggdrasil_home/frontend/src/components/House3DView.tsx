import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Building2,
  Compass,
  Cpu,
  Droplets,
  Flame,
  Gauge,
  Grid,
  Home,
  Layers,
  Lightbulb,
  Plug,
  Plus,
  Power,
  Radio,
  RotateCw,
  Thermometer,
} from 'lucide-react'
import { mainMeterColor, usePowerGoals } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import type { FloorplanFloor, FloorplanNode, FloorplanNodeIcon, RoofConfig, RoofType } from '../types/floorplan'
import type { HAEntityState } from '../types/ha'
import { formatNumberNb, parseNumericState } from '../utils/format'
import { computePolygonAreaM2, computePolygonCentroid, isPointInPolygon, polygonToSvgPath } from '../utils/geometry'
import { FootprintControlCard } from './FootprintControlCard'
import { Roof3D } from './Roof3D'

import { diagnose, higherSeverity, reference, type Category, type References } from '../utils/heimdall'
import { canControl } from '../services/serverSync'

interface House3DViewProps {
  healthReady: boolean
  minute: number
  floors: FloorplanFloor[]
  activeFloorId: string
  roof: RoofConfig
  states: Record<string, HAEntityState>
  mainPowerEntityId: string
  globalNodeScale: number
  stageHeightPx: number
  wideCanvas: boolean
  showFlow: boolean
  showHeatmap: boolean
  showLabels: boolean
  serviceBusy: string | null
  onSelectFloor: (floorId: string) => void
  onOpenFloorMode: (floorId: string, mode: '2d' | '3d') => void
  onQuickAddSecondFloor: () => void
  onUpdateRoof: (patch: Partial<RoofConfig>) => void
  onScaleAreaM2: (targetM2: number, keepRoomM2: boolean, applyAll: boolean) => void
  onSetDimensions: (widthM: number, heightM: number, keepRoomM2: boolean, applyAll: boolean) => void
  onDeleteFloor: (floorId: string) => void
  onCallService: (
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    targetEntityId: string
  ) => void
}

const CANVAS_W = 1000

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

function shortNodeLabel(node: FloorplanNode): string {
  if (node.shortLabel?.trim()) return node.shortLabel.trim()
  return node.label.length > 10 ? `${node.label.slice(0, 9).trim()}…` : node.label
}

export function House3DView({
  floors,
  activeFloorId,
  roof,
  healthReady,
  minute,
  states,
  mainPowerEntityId,
  globalNodeScale,
  stageHeightPx,
  wideCanvas,
  showFlow,
  showHeatmap,
  showLabels,
  serviceBusy,
  onSelectFloor,
  onOpenFloorMode,
  onQuickAddSecondFloor,
  onUpdateRoof,
  onScaleAreaM2,
  onSetDimensions,
  onDeleteFloor,
  onCallService,
}: House3DViewProps) {
  const { t, locale } = useLanguage()
  const goals = usePowerGoals()
  const alerts = useMemo(() => {
    const map = new Map<string, Category>()
    if (!healthReady) return map
    const refs: References = new Map()
    for (const floor of floors) for (const node of floor.nodes) {
      reference(refs, node.entityId, floor.name)
      reference(refs, node.linkedControlEntityId, floor.name)
    }
    for (const row of diagnose(states, refs, minute * 60000, true)) {
      const next = higherSeverity(map.get(row.id), row.kind)
      if (next) map.set(row.id, next)
    }
    return map
  }, [healthReady, floors, states, minute])

  const [focusedFloorId, setFocusedFloorId] = useState<string | null>(null)
  const [hoveredFloorId, setHoveredFloorId] = useState<string | null>(null)
  const [hoveredNodeTooltip, setHoveredNodeTooltip] = useState<{
    label: string
    entityId: string
    metric: string
    floorName: string
    accent: string
    alert?: Category
    x: number
    y: number
  } | null>(null)

  // 3D Hus kamera + etasjeavstand
  const [tilt, setTilt] = useState(58)
  const [rotate, setRotate] = useState(-34)
  const [zoom, setZoom] = useState(0.76)
  const [floorSpacing, setFloorSpacing] = useState(125)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const orbitRef = useRef<{ startX: number; startY: number; startRot: number; startTilt: number } | null>(null)

  // Musehjul-zoom (non-passive listener så siden ikke scroller mens man zoomer i 3D-huset)
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      const delta = -Math.sign(e.deltaY) * 0.06
      setZoom((prev) => Math.max(0.45, Math.min(1.5, Number((prev + delta).toFixed(2)))))
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [])

  const totalMeterW = mainPowerEntityId ? parseNumericState(states[mainPowerEntityId]) ?? 0 : 0

  const activeFloorObj = floors.find((f) => f.id === activeFloorId) ?? floors[0]
  const aspectRatio = Math.max(0.6, Math.min(2.3, activeFloorObj.widthM / Math.max(1, activeFloorObj.heightM)))
  const canvasH = Math.round(CANVAS_W / aspectRatio)

  // Beregn full sanntidsinfo for hver etasje i 3D-huset
  const floorSummaries = useMemo(() => {
    return floors.map((floor, idx) => {
      const areaM2 = floor.rooms.reduce(
        (sum, rm) => sum + computePolygonAreaM2(rm.points, floor.widthM, floor.heightM),
        0
      )

      const nodes = floor.nodes.map((node) => {
        const entity = states[node.entityId]
        const ctrl = node.linkedControlEntityId ? states[node.linkedControlEntityId] : undefined
        const unit = String(entity?.attributes.unit_of_measurement ?? '')
        const numVal = parseNumericState(entity)
        let watts: number | null = null
        if (unit === 'W' && numVal !== null) watts = Math.round(numVal)
        else if (unit === 'kW' && numVal !== null) watts = Math.round(numVal * 1000)

        const isClimate = node.entityId.startsWith('climate.')
        const hvacAction = String(ctrl?.attributes.hvac_action ?? entity?.attributes.hvac_action ?? '')
        const isHeating = hvacAction === 'heating'
        const isActive =
          (watts !== null && watts >= 5) ||
          isHeating ||
          entity?.state === 'on' ||
          Boolean(node.isHub && totalMeterW > 0)

        let metric = '—'
        if (watts !== null) metric = `${formatNumberNb(watts, 0, locale)} W`
        else if (isClimate && typeof entity?.attributes.current_temperature === 'number') {
          metric = `${formatNumberNb(entity.attributes.current_temperature, 1, locale)} °C`
        } else if (numVal !== null) {
          metric = `${formatNumberNb(numVal, unit === '°C' ? 1 : 0, locale)} ${unit}`.trim()
        } else if (entity) {
          metric = entity.state
        }

        let accent = '#22d3ee'
        if (node.isHub) accent = mainMeterColor(totalMeterW, goals)
        else if (watts !== null) accent = watts >= 700 ? '#f59e0b' : watts >= 100 ? '#38bdf8' : watts >= 5 ? '#10b981' : '#64748b'
        else if (isClimate) accent = isHeating ? '#f59e0b' : '#ec4899'
        else if (node.icon === 'thermostat') accent = '#a855f7'

        return {
          node,
          entity,
          ctrl,
          watts,
          metric,
          isActive,
          accent,
          pillarH: isActive
            ? Math.round(22 + Math.min(1, ((node.isHub ? totalMeterW * 0.35 : watts ?? 300) / 1600)) * 56)
            : 12,
        }
      })

      const measuredWatts = nodes.reduce((s, n) => s + (!n.node.isHub && n.watts ? n.watts : 0), 0)

      const rooms = floor.rooms.map((rm) => {
        let rmWatts = 0
        for (const n of nodes) {
          if (!n.node.isHub && n.watts && isPointInPolygon({ x: n.node.x, y: n.node.y }, rm.points)) {
            rmWatts += n.watts
          }
        }
        return {
          room: rm,
          watts: rmWatts,
          areaM2: computePolygonAreaM2(rm.points, floor.widthM, floor.heightM),
          centroid: computePolygonCentroid(rm.points),
          svgPath: polygonToSvgPath(rm.points, CANVAS_W, canvasH),
        }
      })

      return {
        floor,
        index: idx,
        areaM2,
        measuredWatts,
        nodes,
        rooms,
        hubNode: nodes.find((n) => n.node.isHub) ?? null,
      }
    })
  }, [floors, states, locale, totalMeterW, canvasH])

  const totalHouseAreaM2 = useMemo(
    () => floorSummaries.reduce((s, f) => s + f.areaM2, 0),
    [floorSummaries]
  )

  const focusedIndex = useMemo(
    () => (focusedFloorId ? floorSummaries.findIndex((f) => f.floor.id === focusedFloorId) : -1),
    [floorSummaries, focusedFloorId]
  )

  const focusedSummary = focusedIndex >= 0 ? floorSummaries[focusedIndex] : null

  // Total høyde på byggets vertikale søyler og stigeledning
  const stackSpanPx = Math.max(0, (floorSummaries.length - 1) * floorSpacing)
  const centerOffsetZ = stackSpanPx / 2

  const handleFloorClick = (floorId: string) => {
    onSelectFloor(floorId)
    setFocusedFloorId((cur) => (cur === floorId ? null : floorId))
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Venstre: 3D Hus Scene */}
      <div
        ref={stageRef}
        className={`${
          wideCanvas ? 'xl:col-span-12' : 'xl:col-span-9'
        } glass-card rounded-2xl relative overflow-hidden select-none cursor-grab active:cursor-grabbing transition-all`}
        style={{ minHeight: `${stageHeightPx}px` }}
        onPointerDown={(e) => {
          if (!(e.target as HTMLElement).closest('button')) {
            orbitRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              startRot: rotate,
              startTilt: tilt,
            }
          }
        }}
        onPointerMove={(e) => {
          if (!orbitRef.current) return
          const dx = e.clientX - orbitRef.current.startX
          const dy = e.clientY - orbitRef.current.startY
          setRotate(Math.max(-75, Math.min(75, Math.round(orbitRef.current.startRot - dx * 0.28))))
          setTilt(Math.max(22, Math.min(72, Math.round(orbitRef.current.startTilt - dy * 0.22))))
        }}
        onPointerUp={() => {
          orbitRef.current = null
        }}
        onPointerLeave={() => {
          orbitRef.current = null
          setHoveredNodeTooltip(null)
        }}
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(56,189,248,0.1)_0%,rgba(8,12,20,0.96)_72%)] pointer-events-none" />

        {/* Topp HUD */}
        <div className="absolute top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
            <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-500/35 text-xs flex items-center gap-2 shadow-lg">
              <Home className="w-3.5 h-3.5 text-cyan-400" />
              <span className="font-bold text-white tabular-nums">
                {floors.length} {floors.length === 1 ? 'etg.' : 'etg.'} · {formatNumberNb(totalHouseAreaM2, 0, locale)} m²
              </span>
              <span className="text-slate-600">·</span>
              <span className="font-bold text-cyan-300 tabular-nums">
                {formatNumberNb(totalMeterW, 0, locale)} W
              </span>
            </div>

            {focusedSummary && (
              <button
                type="button"
                onClick={() => setFocusedFloorId(null)}
                className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-lg"
              >
                <Layers className="w-3.5 h-3.5" />
                {t.houseShowAll}
              </button>
            )}
          </div>

          <div className="hidden lg:block px-2.5 py-1.5 rounded-xl bg-slate-950/75 backdrop-blur-md border border-slate-800 text-[11px] text-slate-400">
            {t.houseClickHint}
          </div>
        </div>

        {/* Hvis brukeren bare har 1 etasje lagret: 1-klikk tips for å legge til 2. etasje */}
        {floors.length === 1 && (
          <div className="absolute bottom-3 left-3 right-3 z-30 rounded-xl bg-amber-500/15 border border-amber-500/35 backdrop-blur-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-200">{t.houseSingleFloorTip}</span>
            <button
              type="button"
              onClick={onQuickAddSecondFloor}
              className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold cursor-pointer"
            >
              {t.houseAdd2ndQuick}
            </button>
          </div>
        )}

        {/* 3D Hus Perspektiv-scene */}
        <div
          className="w-full flex items-center justify-center p-4"
          style={{ height: `${stageHeightPx}px`, perspective: '1650px' }}
        >
          <div
            className="relative w-full transition-transform duration-300 ease-out"
            style={{
              maxWidth: wideCanvas ? '960px' : '780px',
              aspectRatio: `${aspectRatio}`,
              transformStyle: 'preserve-3d',
              transform: `translateY(${floors.length > 1 ? 26 : 0}px) rotateX(${tilt}deg) rotateZ(${rotate}deg) scale(${zoom})`,
            }}
          >
            {/* Grunnskygge under huset */}
            <div
              className="absolute inset-0 rounded-3xl pointer-events-none"
              style={{
                transform: `translateZ(${-centerOffsetZ - 28}px)`,
                background: 'radial-gradient(ellipse at center, rgba(34,211,238,0.16) 0%, rgba(0,0,0,0.65) 55%, transparent 78%)',
                filter: 'blur(18px)',
              }}
            />

            {/* Vertikale 3D hjørnesøyler + glødende strøm-stigeledning gjennom alle etasjer */}
            {floors.length > 1 && (
              <>
                {[
                  { x: '1%', y: '1%' },
                  { x: '99%', y: '1%' },
                  { x: '1%', y: '99%' },
                  { x: '99%', y: '99%' },
                ].map((corner, i) => (
                  <div
                    key={i}
                    className="absolute pointer-events-none"
                    style={{
                      left: corner.x,
                      top: corner.y,
                      width: '2px',
                      height: `${stackSpanPx}px`,
                      background: 'linear-gradient(to top, rgba(56,189,248,0.38), rgba(139,92,246,0.28))',
                      transformOrigin: 'bottom center',
                      transform: `translate(-50%, -100%) translateZ(${-centerOffsetZ}px) rotateX(-90deg)`,
                    }}
                  />
                ))}

                {/* Glødende vertikal hovedstigeledning fra Eva HAN opp gjennom etasjene */}
                {showFlow && (
                  <div
                    className="absolute pointer-events-none"
                    style={{
                      left: '11%',
                      top: '20%',
                      width: '5px',
                      height: `${stackSpanPx}px`,
                      borderRadius: '999px',
                      background:
                        'linear-gradient(to top, rgba(34,211,238,0.95) 0%, rgba(56,189,248,0.65) 55%, rgba(168,85,247,0.85) 100%)',
                      boxShadow: '0 0 18px rgba(34,211,238,0.85)',
                      transformOrigin: 'bottom center',
                      transform: `translate(-50%, -100%) translateZ(${-centerOffsetZ}px) rotateX(-90deg)`,
                    }}
                  />
                )}
              </>
            )}

            {/* Hver etasjeplate i 3D-stabelen */}
            {floorSummaries.map((summary) => {
              const { floor, index, areaM2, measuredWatts, nodes, rooms, hubNode } = summary
              const isFocused = focusedFloorId === floor.id
              const isHovered = hoveredFloorId === floor.id
              const isAboveFocused = focusedIndex >= 0 && index > focusedIndex
              const isBelowFocused = focusedIndex >= 0 && index < focusedIndex

              let zPx = index * floorSpacing - centerOffsetZ
              if (isAboveFocused) zPx += 125
              else if (isBelowFocused) zPx -= 24
              else if (isHovered && focusedIndex === -1) zPx += 10

              const slabOpacity = isAboveFocused ? 0.14 : isBelowFocused ? 0.36 : 1
              const originX = hubNode ? hubNode.node.x : 11
              const originY = hubNode ? hubNode.node.y : 20

              return (
                <div
                  key={floor.id}
                  onMouseEnter={() => !isAboveFocused && setHoveredFloorId(floor.id)}
                  onMouseLeave={() => setHoveredFloorId((c) => (c === floor.id ? null : c))}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!isAboveFocused) handleFloorClick(floor.id)
                  }}
                  className={`absolute inset-0 rounded-2xl border floorplan-grid-bg transition-all duration-500 ease-out ${
                    isAboveFocused ? 'pointer-events-none' : 'cursor-pointer'
                  }`}
                  style={{
                    transformStyle: 'preserve-3d',
                    transform: `translateZ(${zPx}px)`,
                    opacity: slabOpacity,
                    backgroundColor: isFocused
                      ? 'rgba(12, 22, 40, 0.94)'
                      : 'rgba(11, 18, 32, 0.84)',
                    borderColor: isFocused
                      ? 'rgba(34, 211, 238, 0.85)'
                      : isHovered
                        ? 'rgba(56, 189, 248, 0.6)'
                        : 'rgba(56, 189, 248, 0.28)',
                    borderWidth: isFocused ? '2px' : '1.5px',
                    boxShadow: isFocused
                      ? '0 22px 50px rgba(0,0,0,0.75), 0 0 38px rgba(34,211,238,0.28), 0 8px 0 rgba(15,23,42,0.95)'
                      : '0 16px 35px rgba(0,0,0,0.6), 0 6px 0 rgba(15,23,42,0.92)',
                  }}
                >
                  {/* Importert plantegningsbilde på etasjen */}
                  {floor.background && (
                    <img
                      src={floor.background.dataUrl}
                      alt={floor.background.fileName}
                      draggable={false}
                      className={`absolute inset-0 w-full h-full object-contain rounded-2xl pointer-events-none ${
                        floor.background.blueprintFilter ? 'floorplan-blueprint-filter' : ''
                      }`}
                      style={{ opacity: floor.background.opacity }}
                    />
                  )}

                  {/* SVG: Polygon-rom + Varmeglo + Animerte strømpulser */}
                  <svg
                    viewBox={`0 0 ${CANVAS_W} ${canvasH}`}
                    className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
                    style={{ transform: 'translateZ(3px)' }}
                  >
                    {rooms.map(({ room, watts, areaM2: rmArea, centroid, svgPath }) => {
                      const glow = watts >= 700 ? '#f59e0b' : watts >= 50 ? '#22d3ee' : room.color
                      const cx = (centroid.x / 100) * CANVAS_W
                      const cy = (centroid.y / 100) * canvasH
                      return (
                        <g key={room.id}>
                          <path
                            d={svgPath}
                            fill={showHeatmap && watts > 0 ? glow : '#0f172a'}
                            fillOpacity={showHeatmap && watts > 0 ? 0.22 : 0.34}
                            stroke={glow}
                            strokeOpacity={watts > 0 ? 0.78 : 0.45}
                            strokeWidth="2"
                          />
                          <text
                            x={cx}
                            y={cy - 2}
                            textAnchor="middle"
                            fill="#cbd5e1"
                            fillOpacity="0.85"
                            fontSize="11.5"
                            fontWeight="700"
                          >
                            {room.name.toUpperCase()}
                          </text>
                          <text
                            x={cx}
                            y={cy + 13}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize="10.5"
                            fontWeight="600"
                            className="tabular-nums"
                          >
                            {formatNumberNb(rmArea, 1, locale)} m²
                            {watts > 0 ? ` · ${formatNumberNb(watts, 0, locale)} W` : ''}
                          </text>
                        </g>
                      )
                    })}

                    {/* Strømledninger fra hovedmåler/stigeledning til enheter på denne etasjen */}
                    {showFlow &&
                      nodes
                        .filter((n) => !hubNode || n.node.id !== hubNode.node.id)
                        .map((n) => {
                          const x1 = (originX / 100) * CANVAS_W
                          const y1 = (originY / 100) * canvasH
                          const x2 = (n.node.x / 100) * CANVAS_W
                          const y2 = (n.node.y / 100) * canvasH
                          const mx = (x1 + x2) / 2
                          const my = (y1 + y2) / 2 - 28
                          const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
                          const speed = n.watts && n.watts > 0 ? Math.max(0.85, 3.8 - Math.log10(n.watts + 10)) : 4
                          return (
                            <g key={`hwire-${n.node.id}`}>
                              <path
                                d={d}
                                fill="none"
                                stroke={n.accent}
                                strokeOpacity={n.isActive ? 0.85 : 0.3}
                                strokeWidth={n.isActive ? 2.6 : 1.3}
                                className={n.isActive ? 'energy-flow-dash' : undefined}
                                style={n.isActive ? { animationDuration: `${speed}s` } : undefined}
                              />
                              {n.isActive && (
                                <circle r="4.5" fill={n.accent}>
                                  <animateMotion dur={`${speed}s`} repeatCount="indefinite" path={d} />
                                </circle>
                              )}
                            </g>
                          )
                        })}
                  </svg>

                  {/* 3D Energisøyler på etasjen */}
                  {nodes.map((n) => {
                    const alert = higherSeverity(
                      alerts.get(n.node.entityId),
                      n.node.linkedControlEntityId ? alerts.get(n.node.linkedControlEntityId) : undefined
                    )
                    const Icon = getNodeIcon(n.node.icon)
                    const effScale = Math.max(0.55, Math.min(1.4, globalNodeScale * (n.node.scale ?? 1)))
                    const showNodeLabels = showLabels && (isFocused || focusedIndex === -1)

                    return (
                      <div
                        key={n.node.id}
                        className="absolute"
                        style={{
                          left: `${n.node.x}%`,
                          top: `${n.node.y}%`,
                          transformStyle: 'preserve-3d',
                          transform: 'translateZ(6px)',
                        }}
                      >
                        <div
                          className="relative"
                          style={{
                            transformStyle: 'preserve-3d',
                            transform: `rotateZ(${-rotate}deg) rotateX(${-tilt}deg)`,
                          }}
                        >
                          <div
                            className="absolute left-0 bottom-0 -translate-x-1/2 rounded-full pointer-events-none"
                            style={{
                              width: `${Math.round((n.isActive ? 9 : 5) * effScale)}px`,
                              height: `${n.pillarH}px`,
                              background: `linear-gradient(to top, ${n.accent}dd 0%, ${n.accent}33 100%)`,
                              boxShadow: n.isActive ? `0 0 14px ${n.accent}99` : 'none',
                            }}
                          />
                          <button
                            type="button"
                            onMouseEnter={(e) => {
                              const box = stageRef.current?.getBoundingClientRect()
                              if (!box) return
                              setHoveredNodeTooltip({
                                label: n.node.label,
                                entityId: n.node.entityId,
                                metric: n.metric,
                                floorName: floor.name,
                                accent: n.accent,
                                alert,
                                x: e.clientX - box.left,
                                y: e.clientY - box.top,
                              })
                            }}
                            onMouseLeave={() => setHoveredNodeTooltip(null)}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleFloorClick(floor.id)
                            }}
                            className="absolute left-0 flex flex-col items-center gap-0.5 cursor-pointer origin-bottom"
                            style={{
                              bottom: `${n.pillarH - 6}px`,
                              transform: `translateX(-50%) scale(${effScale})`,
                            }}
                          >
                            <div
                              className="relative w-8 h-8 rounded-full flex items-center justify-center border-2 shadow-lg"
                              style={{
                                backgroundColor: '#0b1220',
                                borderColor: n.accent,
                                color: n.accent,
                                boxShadow: `0 0 14px ${n.accent}77`,
                              }}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {alert && (
                                <span
                                  title={t.heimdall.title + ' · ' + t.heimdall[alert]}
                                  className="absolute -top-2 -right-2 rounded-full bg-amber-300 text-slate-950 w-4 h-4 flex items-center justify-center text-[10px] leading-none font-bold shadow"
                                >
                                  !
                                </span>
                              )}
                            </div>
                            {showNodeLabels && (
                              <div className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700/80 whitespace-nowrap text-center">
                                <div className="text-[9.5px] font-semibold text-slate-200 leading-tight">
                                  {shortNodeLabel(n.node)}
                                </div>
                                <div
                                  className="text-[10px] font-bold tabular-nums leading-tight"
                                  style={{ color: n.accent }}
                                >
                                  {n.metric}
                                </div>
                              </div>
                            )}
                          </button>
                        </div>
                      </div>
                    )
                  })}

                  {/* Klikkbar flytende etasje-fane på høyre ytterkant av hver 3D-etasje */}
                  <div
                    className="absolute right-[-14px] top-1/2"
                    style={{
                      transformStyle: 'preserve-3d',
                      transform: `translateZ(10px) rotateZ(${-rotate}deg) rotateX(${-tilt}deg)`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleFloorClick(floor.id)
                      }}
                      className={`px-3 py-1.5 rounded-xl border backdrop-blur-md shadow-xl whitespace-nowrap flex items-center gap-2 text-xs font-semibold transition cursor-pointer ${
                        isFocused
                          ? 'bg-cyan-500/30 border-cyan-300 text-white scale-105'
                          : 'bg-slate-950/90 border-slate-700 text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{floor.name}</span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatNumberNb(areaM2, 0, locale)} m²
                      </span>
                      {measuredWatts > 0 && (
                        <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                          {formatNumberNb(measuredWatts, 0, locale)} W
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              )
            })}

            {/* Ekte 3D-tak over øverste etasje (Saltak / Skråtak / Flatt / Valmtak) */}
            <Roof3D
              roof={roof}
              baseZ={
                (floorSummaries.length - 1) * floorSpacing -
                centerOffsetZ +
                roof.heightOffsetPx +
                (focusedIndex >= 0 ? 140 : 0)
              }
              isFaded={focusedIndex >= 0}
              canvasW={CANVAS_W}
              canvasH={canvasH}
            />
          </div>
        </div>

        {/* Skarp flytende mouseover-tooltip over 3D-huset */}
        {hoveredNodeTooltip && (
          <div
            className="absolute z-50 w-[230px] rounded-xl bg-slate-950/95 border border-slate-700 backdrop-blur-md p-3 shadow-2xl pointer-events-none"
            style={{
              left: `${Math.max(12, Math.min((stageRef.current?.clientWidth ?? 800) - 245, hoveredNodeTooltip.x + 14))}px`,
              top: `${Math.max(12, hoveredNodeTooltip.y > 120 ? hoveredNodeTooltip.y - 96 : hoveredNodeTooltip.y + 16)}px`,
            }}
          >
            <div className="text-xs font-bold text-white leading-tight">{hoveredNodeTooltip.label}</div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">{hoveredNodeTooltip.entityId}</div>
            <div className="mt-2 pt-1.5 border-t border-slate-800 flex items-center justify-between text-xs">
              <span className="font-bold tabular-nums" style={{ color: hoveredNodeTooltip.accent }}>
                {hoveredNodeTooltip.metric}
              </span>
              <span className="text-slate-400">{hoveredNodeTooltip.floorName}</span>
            </div>
            {hoveredNodeTooltip.alert && (
              <div className="mt-1.5 text-[11px] font-semibold text-amber-300">
                {t.heimdall.title} · {t.heimdall[hoveredNodeTooltip.alert]}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Høyre sidepanel: Etasjeliste + Grunnflate (m²) + 3D Hus-kamera */}
      {!wideCanvas && (
      <div className="xl:col-span-3 flex flex-col gap-4">
        {/* Grunnflate (m²) kontrollkort */}
        <FootprintControlCard
          floor={activeFloorObj}
          floorCount={floors.length}
          onScaleAreaM2={onScaleAreaM2}
          onSetDimensions={onSetDimensions}
          onDeleteFloor={() => onDeleteFloor(activeFloorObj.id)}
        />

        {/* Etasjeoversikt (øverste etasje øverst, som et hus!) */}
        <section className="glass-card rounded-2xl p-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-cyan-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                {t.houseFloorsTitle}
              </h3>
            </div>
            {focusedSummary && (
              <button
                type="button"
                onClick={() => setFocusedFloorId(null)}
                className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                {t.houseShowAll}
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2">
            {floorSummaries.map((s) => {
              const isFoc = focusedFloorId === s.floor.id
              const isAct = activeFloorId === s.floor.id
              return (
                <div
                  key={s.floor.id}
                  className={`rounded-xl border p-3 transition ${
                    isFoc
                      ? 'bg-cyan-500/15 border-cyan-400/55'
                      : isAct
                        ? 'bg-slate-900/80 border-slate-700'
                        : 'bg-slate-900/55 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleFloorClick(s.floor.id)}
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>{s.floor.name}</span>
                        {isFoc && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/25 text-cyan-200">
                            {t.houseFocusedBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {formatNumberNb(s.areaM2, 1, locale)} m² · {s.floor.rooms.length} rom · {s.nodes.length} enh.
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-sm font-bold text-amber-300">
                        {formatNumberNb(s.measuredWatts, 0, locale)}{' '}
                        <span className="text-[10px] font-normal text-slate-400">W</span>
                      </div>
                    </div>
                  </button>

                  {isFoc && (
                    <div className="mt-2.5 pt-2.5 border-t border-cyan-500/25 flex flex-col gap-2">
                      {/* Raske kontroller for enheter i fokusert etasje */}
                      {s.nodes.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                          {s.nodes.map((n) => (
                            <div
                              key={n.node.id}
                              className="flex items-center justify-between gap-2 text-[11px] bg-slate-950/60 rounded-lg px-2.5 py-1.5 border border-slate-800"
                            >
                              <span className="text-slate-200 truncate">{n.node.label}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-semibold tabular-nums" style={{ color: n.accent }}>
                                  {n.metric}
                                </span>
                                {n.ctrl && (
                                  <button
                                    type="button"
                                    disabled={serviceBusy === n.ctrl.entity_id || !canControl(n.ctrl.entity_id)}
                                    onClick={() => {
                                      const dom = n.ctrl!.entity_id.split('.')[0]
                                      if (dom === 'climate') {
                                        onCallService(
                                          'climate',
                                          'set_hvac_mode',
                                          { hvac_mode: n.ctrl!.state === 'off' ? 'heat' : 'off' },
                                          n.ctrl!.entity_id
                                        )
                                      } else {
                                        onCallService(dom, 'toggle', {}, n.ctrl!.entity_id)
                                      }
                                    }}
                                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer disabled:opacity-40"
                                  >
                                    <Power className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenFloorMode(s.floor.id, '3d')}
                          className="py-1.5 px-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-100 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Box className="w-3 h-3" />
                          {t.houseOpenFloor3d}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFloorMode(s.floor.id, '2d')}
                          className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Grid className="w-3 h-3" />
                          {t.houseOpenFloor2d}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onQuickAddSecondFloor}
            className="w-full py-2 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-dashed border-slate-700 hover:border-cyan-500/45 text-xs font-medium text-slate-300 hover:text-cyan-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.newFloorBtn}
          </button>
        </section>

        {/* Enkel Tak-kontroll (Saltak, Skråtak, Flatt, Valmtak, Av + vinkel/høyde/retning) */}
        <section className="glass-card rounded-2xl p-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Home className="w-4 h-4 text-cyan-400" />
              <h3 className="font-semibold uppercase tracking-wider text-slate-200">{t.roofTitle}</h3>
            </div>
            {roof.type !== 'none' && roof.type !== 'flat' && (
              <button
                type="button"
                onClick={() =>
                  onUpdateRoof({ direction: ((roof.direction + 1) % 4) as 0 | 1 | 2 | 3 })
                }
                title={t.roofRotateBtn}
                className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-cyan-200 flex items-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3 h-3" />
                90°
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: 'gable', label: t.roofGable },
                { id: 'shed', label: t.roofShed },
                { id: 'flat', label: t.roofFlat },
                { id: 'hip', label: t.roofHip },
                { id: 'none', label: t.roofNone },
              ] as Array<{ id: RoofType; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateRoof({ type: opt.id })}
                className={`py-1.5 px-1 rounded-lg border text-[10.5px] font-semibold transition cursor-pointer truncate ${
                  roof.type === opt.id
                    ? 'bg-cyan-500/25 border-cyan-400/55 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {roof.type !== 'none' && (
            <div className="flex flex-col gap-2">
              {roof.type !== 'flat' && (
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-slate-400 tabular-nums">
                    <span>{t.roofPitchLabel}</span>
                    <span className="text-cyan-300 font-semibold">{roof.pitchDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={45}
                    value={roof.pitchDeg}
                    onChange={(e) => onUpdateRoof({ pitchDeg: Number(e.target.value) })}
                    className="accent-cyan-400"
                  />
                </label>
              )}

              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-slate-400 tabular-nums">
                  <span>{t.roofHeightLabel}</span>
                  <span>{roof.heightOffsetPx} px</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={130}
                  value={roof.heightOffsetPx}
                  onChange={(e) => onUpdateRoof({ heightOffsetPx: Number(e.target.value) })}
                  className="accent-cyan-400"
                />
              </label>
            </div>
          )}
        </section>

        {/* 3D Hus Kamera & Etasjeavstand */}
        <section className="glass-card rounded-2xl p-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            <h3 className="font-semibold uppercase tracking-wider text-slate-300">{t.cameraTitle}</h3>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTilt(58)
                setRotate(-34)
                setZoom(0.76)
                setFloorSpacing(155)
              }}
              className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
            >
              {t.housePresetExploded}
            </button>
            <button
              type="button"
              onClick={() => {
                setTilt(56)
                setRotate(-30)
                setZoom(0.84)
                setFloorSpacing(80)
              }}
              className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
            >
              {t.housePresetCompact}
            </button>
            <button
              type="button"
              onClick={() => {
                setTilt(70)
                setRotate(-12)
                setZoom(0.8)
                setFloorSpacing(130)
              }}
              className="py-1.5 px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer truncate"
            >
              {t.housePresetSide}
            </button>
          </div>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-slate-400 tabular-nums">
              <span>{t.houseSpacing}</span>
              <span>{floorSpacing} px</span>
            </div>
            <input
              type="range"
              min={55}
              max={185}
              value={floorSpacing}
              onChange={(e) => setFloorSpacing(Number(e.target.value))}
              className="accent-cyan-400"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-slate-400 tabular-nums">
              <span>{t.cameraTilt}</span>
              <span>{tilt}°</span>
            </div>
            <input
              type="range"
              min={22}
              max={72}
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
              min={0.45}
              max={1.5}
              step={0.02}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="accent-cyan-400"
            />
          </label>
        </section>
      </div>
      )}
    </div>
  )
}
