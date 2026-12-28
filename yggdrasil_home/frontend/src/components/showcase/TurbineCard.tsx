import { useRef } from 'react'
import { ArrowLeftRight, Fan, RotateCcw, RotateCw } from 'lucide-react'
import { useDraftValue } from '../../hooks/useDraftValue'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import { fanInfo } from '../../utils/showcase'
import { DeviceCardHeader } from '../DeviceCardHeader'
import { Particles } from './Particles'
import { Pill, Shell, Split, useShowcase, type ShowcaseCardProps } from './parts'
import { Ring } from './Ring'
import { useFrame } from './useFrame'

const BLADES = 5
const BLADE = 'M100 92C90 70 88 38 104 14c14-6 32 4 34 20 2 20-14 40-30 60Z'

function Rotor({ speed, reverse }: { speed: number; reverse: boolean }) {
  const ref = useRef<SVGGElement>(null)
  const motion = useRef({ angle: 0, speed: 0 })
  const wanted = speed ? (90 + speed * 7) * (reverse ? -1 : 1) : 0
  // Runs up and down like a real rotor instead of changing speed at once.
  useFrame(ref, (_, delta) => {
    const now = motion.current
    now.speed += (wanted - now.speed) * (1 - Math.exp(-delta * 1.6))
    now.angle = (now.angle + now.speed * delta) % 360
    ref.current?.setAttribute('transform', `rotate(${now.angle.toFixed(1)} 100 100)`)
  }, true, 60)
  return (
    <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full" aria-hidden="true">
      <defs>
        <linearGradient id="showcase-blade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ecfeff" stopOpacity="0.95" /><stop offset="1" stopColor="#0891b2" stopOpacity="0.35" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill="rgba(2,6,23,0.45)" stroke="rgba(255,255,255,0.08)" />
      <circle cx="100" cy="100" r="86" fill="#22d3ee" opacity={speed * 0.0016} />
      <g ref={ref}>
        {Array.from({ length: BLADES }, (_, i) => (
          <path key={i} d={BLADE} fill="url(#showcase-blade)" opacity={speed ? 1 - speed * 0.004 : 0.45} transform={`rotate(${(i * 360) / BLADES} 100 100)`} />
        ))}
      </g>
      <circle cx="100" cy="100" r="33" fill="#0b1220" stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
    </svg>
  )
}

/** Fan whose rotor turns with the real speed. */
export function TurbineCard({ entityId, title }: ShowcaseCardProps) {
  const { t } = useLanguage()
  const { states, serviceBusy, onCallService } = useShowcase()
  const fan = fanInfo(states[entityId])
  const locked = !fan.available || !canControl(entityId)
  const call = (service: string, data: Record<string, unknown> = {}) => onCallService('fan', service, data, entityId)
  const speed = useDraftValue(fan.percentage, value => call('set_percentage', { percentage: Math.round(value) }))
  // Fans without a reported speed still turn when they are on.
  const shown = speed.shown ?? (fan.isOn ? 50 : 0)

  const rotor = (
    <>
      <Rotor speed={shown} reverse={fan.reverse} />
      <span className="relative text-xl font-bold text-white tabular-nums">
        {fan.canSpeed && speed.shown !== null ? <>{Math.round(speed.shown)}<span className="text-[11px] text-slate-400"> %</span></> : fan.isOn ? t.on : t.off}
      </span>
    </>
  )

  return (
    <Shell
      glow="#22d3ee"
      power={shown ? 0.25 + shown / 150 : 0}
      backdrop={<Particles kind="wind" strength={shown / 100} className="absolute inset-0 w-full h-full pointer-events-none" />}
    >
      <DeviceCardHeader
        icon={Fan}
        title={title}
        status={!fan.available ? t.unavailable : !fan.isOn ? t.off : [t.on, fan.preset].filter(Boolean).join(' · ')}
        entityId={entityId}
        isOn={fan.isOn}
        color="#22d3ee"
        disabled={locked || serviceBusy === entityId}
        onToggle={() => call('toggle')}
      />
      <Split
        visual={fan.canSpeed ? (
          <Ring
            label={`${title}: ${t.showcase.speed}`} control={speed} min={0} max={100} step={fan.step} disabled={locked}
            dim={!shown} color={ratio => `color-mix(in srgb, #67e8f9 ${Math.round(40 + ratio * 60)}%, #0e7490)`}
            format={value => `${Math.round(value)} %`}
          >
            {rotor}
          </Ring>
        ) : <div className="relative w-52 aspect-square mx-auto flex items-center justify-center">{rotor}</div>}
      >
        {fan.presets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {fan.presets.map(preset => (
              <Pill key={preset} label={preset} active={preset === fan.preset} disabled={locked} onClick={() => call('set_preset_mode', { preset_mode: preset })} />
            ))}
          </div>
        )}
        {fan.canSpeed && !fan.presets.length && (
          <div className="flex gap-2">
            {[25, 50, 75, 100].map(value => (
              <Pill key={value} label={`${value} %`} active={Math.round(shown) === value} disabled={locked} onClick={() => { speed.change(value); speed.flush() }} />
            ))}
          </div>
        )}
        {(fan.canOscillate || fan.canReverse) && (
          <div className="flex flex-wrap gap-2">
            {fan.canOscillate && (
              <Pill icon={ArrowLeftRight} label={t.showcase.oscillate} active={fan.oscillating} disabled={locked} onClick={() => call('oscillate', { oscillating: !fan.oscillating })} />
            )}
            {fan.canReverse && (
              <Pill
                icon={fan.reverse ? RotateCcw : RotateCw} label={fan.reverse ? t.showcase.reverse : t.showcase.forward} disabled={locked}
                onClick={() => call('set_direction', { direction: fan.reverse ? 'forward' : 'reverse' })}
              />
            )}
          </div>
        )}
      </Split>
    </Shell>
  )
}
