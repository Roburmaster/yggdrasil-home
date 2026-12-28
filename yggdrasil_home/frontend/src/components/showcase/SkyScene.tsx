import { moonPhase, type SkyLook } from '../../utils/showcase'
import { Particles } from './Particles'
import { ShaderCanvas } from './ShaderCanvas'

interface SkySceneProps {
  look: SkyLook
  /** Degrees above the horizon. */
  elevation: number
  across: number
  nowMs: number
  /** 0–1. */
  wind: number
  scale: number
}

/** The sky as it is now: sun height, clouds, rain, lightning, stars and the phase of the moon. */
export function SkyScene({ look, elevation, across, nowMs, wind, scale }: SkySceneProps) {
  const fallback = elevation > 0 ? '#3b82c4, #93c5e8' : '#050914, #17223f'
  return (
    <div className="absolute inset-0 pointer-events-none" style={{ background: `linear-gradient(180deg, ${fallback})` }}>
      <ShaderCanvas
        shader="sky" scale={scale} className="absolute inset-0 w-full h-full"
        input={{
          a: [elevation, look.cloud, look.gloom, look.fog],
          b: [wind, look.lightning ? 1 : 0, moonPhase(nowMs), across],
          low: [0, 0, 0], high: [0, 0, 0],
        }}
      />
      {look.fall && <Particles kind={look.fall} strength={look.strength} className="absolute inset-0 w-full h-full" />}
    </div>
  )
}
