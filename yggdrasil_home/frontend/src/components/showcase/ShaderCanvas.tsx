import { useRef, useState } from 'react'
import { drawShader, type ShaderInput, type ShaderName } from './shaders'
import { prefersStill, useFrame } from './useFrame'

interface ShaderCanvasProps {
  shader: ShaderName
  input: ShaderInput
  /** Pixels per CSS pixel. Soft pictures need few. */
  scale: number
  /** How fast a.y advances, for motion that speeds up without jumping. */
  spin?: number
  className: string
}

/** Living background. Changes of input glide instead of jumping. Without WebGL nothing is drawn. */
export function ShaderCanvas({ shader, input, scale, spin = 0, className }: ShaderCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const shown = useRef<ShaderInput | null>(null)
  const turned = useRef(0)
  const [failed, setFailed] = useState(false)

  useFrame(ref, (seconds, delta) => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const width = Math.max(1, Math.round(canvas.clientWidth * scale))
    const height = Math.max(1, Math.round(canvas.clientHeight * scale))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const ease = prefersStill() ? 1 : 1 - Math.exp(-delta * 3)
    const from = shown.current ?? input
    const glide = <T extends number[]>(now: T, next: T) => now.map((value, i) => value + (next[i] - value) * ease) as T
    shown.current = { a: glide(from.a, input.a), b: glide(from.b, input.b), low: glide(from.low, input.low), high: glide(from.high, input.high) }
    turned.current += delta * spin
    const frame = shown.current
    const drawn = drawShader(shader, context, seconds, spin ? { ...frame, a: [frame.a[0], turned.current, frame.a[2], frame.a[3]] } : frame)
    if (!drawn) setFailed(true)
  }, !failed)

  return failed ? null : <canvas ref={ref} aria-hidden="true" className={className} />
}
