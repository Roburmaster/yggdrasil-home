export interface Point2D {
  x: number // 0–100 (%)
  y: number // 0–100 (%)
}

export type RoomShapePreset = 'rect' | 'l_shape' | 't_shape' | 'angled'

/**
 * Beregner eksakt areal i kvadratmeter (m²) for et vilkårlig polygon (Shoelace-formelen).
 */
export function computePolygonAreaM2(
  points: Point2D[],
  floorWidthM: number,
  floorHeightM: number
): number {
  if (points.length < 3) return 0
  let sum = 0
  const sx = floorWidthM / 100
  const sy = floorHeightM / 100
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * sx * (b.y * sy) - b.x * sx * (a.y * sy)
  }
  return Math.abs(sum) / 2
}

/**
 * Beregner lengden på én veggkant i meter.
 */
export function computeSegmentLengthM(
  a: Point2D,
  b: Point2D,
  floorWidthM: number,
  floorHeightM: number
): number {
  const dx = ((b.x - a.x) / 100) * floorWidthM
  const dy = ((b.y - a.y) / 100) * floorHeightM
  return Math.hypot(dx, dy)
}

/**
 * Beregner tyngdepunkt (centroid) for polygonet (brukes for etikett og uniform skalering).
 */
export function computePolygonCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 50, y: 50 }
  let area2 = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const cross = a.x * b.y - b.x * a.y
    area2 += cross
    cx += (a.x + b.x) * cross
    cy += (a.y + b.y) * cross
  }
  if (Math.abs(area2) < 1e-6) {
    const avgX = points.reduce((s, p) => s + p.x, 0) / points.length
    const avgY = points.reduce((s, p) => s + p.y, 0) / points.length
    return { x: avgX, y: avgY }
  }
  return { x: cx / (3 * area2), y: cy / (3 * area2) }
}

/**
 * Beregner omsluttende boks i prosent og meter.
 */
export function computePolygonBounds(
  points: Point2D[],
  floorWidthM: number,
  floorHeightM: number
) {
  if (points.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, widthM: 0, heightM: 0 }
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    widthM: ((maxX - minX) / 100) * floorWidthM,
    heightM: ((maxY - minY) / 100) * floorHeightM,
  }
}

/**
 * Ray-casting point-in-polygon for nøyaktig beregning av hvilke enheter som ligger i et rom (også L-form).
 */
export function isPointInPolygon(pt: Point2D, polygon: Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x
    const yi = polygon[i].y
    const xj = polygon[j].x
    const yj = polygon[j].y
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * Skalerer et polygon uniformt rundt sitt tyngdepunkt til eksakt ønsket areal (m²).
 */
export function scalePolygonToAreaM2(
  points: Point2D[],
  targetAreaM2: number,
  floorWidthM: number,
  floorHeightM: number
): Point2D[] {
  const currentArea = computePolygonAreaM2(points, floorWidthM, floorHeightM)
  if (currentArea <= 0.05 || targetAreaM2 <= 0.2) return points
  const factor = Math.sqrt(targetAreaM2 / currentArea)
  const center = computePolygonCentroid(points)

  return points.map((p) => ({
    x: clampPct(center.x + (p.x - center.x) * factor),
    y: clampPct(center.y + (p.y - center.y) * factor),
  }))
}

/**
 * Skalerer polygonets bredde og/eller dybde i meter rundt sitt tyngdepunkt.
 */
export function scalePolygonDimensionsM(
  points: Point2D[],
  nextWidthM: number | null,
  nextHeightM: number | null,
  floorWidthM: number,
  floorHeightM: number
): Point2D[] {
  const bounds = computePolygonBounds(points, floorWidthM, floorHeightM)
  const fx = nextWidthM && bounds.widthM > 0.1 ? nextWidthM / bounds.widthM : 1
  const fy = nextHeightM && bounds.heightM > 0.1 ? nextHeightM / bounds.heightM : 1
  const center = computePolygonCentroid(points)

  return points.map((p) => ({
    x: clampPct(center.x + (p.x - center.x) * fx),
    y: clampPct(center.y + (p.y - center.y) * fy),
  }))
}

export function clampPct(v: number): number {
  return Math.max(1, Math.min(99, Number(v.toFixed(2))))
}

/**
 * Konverterer gammel rektangel-definisjon til 4-punkts polygon.
 */
export function rectToPolygon(x: number, y: number, w: number, h: number): Point2D[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}

/**
 * Ferdige maler for romformer (rektangel, L-form, T-form/utspring, skråvegg).
 */
export function createShapePresetPoints(
  preset: RoomShapePreset,
  cx = 50,
  cy = 50,
  w = 24,
  h = 28
): Point2D[] {
  const x0 = clampPct(cx - w / 2)
  const y0 = clampPct(cy - h / 2)
  const x1 = clampPct(cx + w / 2)
  const y1 = clampPct(cy + h / 2)
  const xm = clampPct(cx)
  const ym = clampPct(cy)

  switch (preset) {
    case 'l_shape':
      return [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: ym },
        { x: xm, y: ym },
        { x: xm, y: y1 },
        { x: x0, y: y1 },
      ]
    case 't_shape':
      return [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: ym },
        { x: clampPct(x0 + w * 0.72), y: ym },
        { x: clampPct(x0 + w * 0.72), y: y1 },
        { x: clampPct(x0 + w * 0.28), y: y1 },
        { x: clampPct(x0 + w * 0.28), y: ym },
        { x: x0, y: ym },
      ]
    case 'angled':
      return [
        { x: x0, y: y0 },
        { x: clampPct(x1 - w * 0.25), y: y0 },
        { x: x1, y: clampPct(y0 + h * 0.35) },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]
    case 'rect':
    default:
      return [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]
  }
}

export function polygonToSvgPath(points: Point2D[], canvasW: number, canvasH: number): string {
  if (points.length === 0) return ''
  return (
    points
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${((p.x / 100) * canvasW).toFixed(1)} ${((p.y / 100) * canvasH).toFixed(1)}`
      )
      .join(' ') + ' Z'
  )
}
