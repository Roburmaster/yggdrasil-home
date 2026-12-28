import { useRef } from 'react'
import { useFrame } from './useFrame'

export type ParticleKind = 'rain' | 'snow' | 'hail' | 'embers' | 'cool' | 'wind'

interface Particle { x: number; y: number; depth: number; seed: number }

const COUNT: Record<ParticleKind, number> = { rain: 130, snow: 90, hail: 50, embers: 34, cool: 34, wind: 26 }

/** Falling, rising or passing particles. Strength is 0–1. */
export function Particles({ kind, strength, className }: { kind: ParticleKind; strength: number; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const items = useRef<Particle[]>([])

  useFrame(ref, (seconds, delta) => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const { clientWidth: width, clientHeight: height } = canvas
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const wanted = Math.round(COUNT[kind] * (0.35 + strength * 0.65) * Math.min(1.6, Math.max(0.6, width / 500)))
    while (items.current.length < wanted) {
      items.current.push({ x: Math.random(), y: Math.random(), depth: Math.random(), seed: Math.random() * 100 })
    }
    items.current.length = wanted
    context.clearRect(0, 0, width, height)
    context.lineCap = 'round'

    for (const item of items.current) {
      const near = 0.4 + item.depth * 0.6
      if (kind === 'wind') {
        item.x += delta * (0.15 + strength * 1.1) * near
        if (item.x > 1.2) { item.x = -0.2; item.y = Math.random() }
        const x = item.x * width
        const y = item.y * height + Math.sin(seconds * 0.8 + item.seed) * 6
        const length = 30 + strength * 90 * near
        const trail = context.createLinearGradient(x - length, 0, x, 0)
        trail.addColorStop(0, 'rgba(165,243,252,0)')
        trail.addColorStop(1, `rgba(165,243,252,${0.28 * near})`)
        context.strokeStyle = trail
        context.lineWidth = 1.4 * near
        context.beginPath()
        context.moveTo(x - length, y)
        context.lineTo(x, y)
        context.stroke()
        continue
      }
      const rising = kind === 'embers'
      const speed = kind === 'rain' ? 1.5 + strength : kind === 'hail' ? 1.9 : kind === 'snow' ? 0.13 + strength * 0.1 : 0.1
      item.y += delta * speed * near * (rising ? -1 : 1)
      if (item.y > 1.05 || item.y < -0.05) { item.y = rising ? 1.05 : -0.05; item.x = Math.random() }
      const sway = kind === 'rain' || kind === 'hail' ? 0 : Math.sin(seconds * (0.5 + near) + item.seed) * 12
      const x = item.x * width + sway
      const y = item.y * height
      if (kind === 'rain') {
        context.strokeStyle = `rgba(200,225,255,${0.16 + 0.34 * near})`
        context.lineWidth = near * 1.5
        context.beginPath()
        context.moveTo(x, y)
        context.lineTo(x - 2.5 * near, y + 17 * near)
        context.stroke()
        continue
      }
      const life = rising ? Math.max(0, item.y) : 1 - Math.max(0, item.y) * 0.7
      const flicker = rising ? 0.6 + 0.4 * Math.sin(seconds * 5 + item.seed * 9) : 1
      const radius = (kind === 'hail' ? 2.2 : kind === 'snow' ? 2.6 : 1.9) * near
      context.fillStyle = rising
        ? `rgba(255,${Math.round(130 + 80 * item.depth)},60,${life * flicker * 0.75})`
        : kind === 'cool' ? `rgba(147,220,255,${life * 0.55})` : `rgba(255,255,255,${0.35 + near * 0.5})`
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.fill()
    }
  }, strength > 0)

  return strength > 0 ? <canvas ref={ref} aria-hidden="true" className={className} /> : null
}
