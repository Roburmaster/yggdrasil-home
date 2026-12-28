import { useRef } from 'react'
import { ArrowDown, ArrowUp, Blinds, Pause, Warehouse } from 'lucide-react'
import { useDraftValue } from '../../hooks/useDraftValue'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import { coverInfo, skyLook, sunPosition } from '../../utils/showcase'
import { SliderControl } from '../TouchSlider'
import { HoldButton, Pill, Shell, useShowcase, type ShowcaseCardProps } from './parts'
import { SkyScene } from './SkyScene'

const SLATS = 13
const PANELS = 5

/** A drawn window with the sky outside. Drag the lower edge of the blind, or the curtain edge, to move it. */
export function WindowCard({ entityId, title }: ShowcaseCardProps) {
  const { t } = useLanguage()
  const { states, nowMs, onCallService } = useShowcase()
  const cover = coverInfo(states[entityId])
  const locked = !cover.available || !canControl(entityId)
  const call = (service: string, data: Record<string, unknown> = {}) => onCallService('cover', service, data, entityId)
  const position = useDraftValue(cover.position, value => call('set_cover_position', { position: value }))
  const tilt = useDraftValue(cover.tilt, value => call('set_cover_tilt_position', { tilt_position: value }))
  const scene = useRef<HTMLDivElement>(null)
  const door = cover.look === 'door'
  const open = position.shown ?? 0
  const closed = 100 - open
  const draggable = cover.canPosition && !door && !locked

  const weather = Object.values(states).find(entity => entity.entity_id.startsWith('weather.'))
  const { elevation, across } = sunPosition(states, nowMs, nowMs)
  const daylight = Math.min(1, Math.max(0, (elevation + 6) / 20))

  const follow = (event: React.PointerEvent) => {
    const box = scene.current!.getBoundingClientRect()
    const share = cover.look === 'curtain'
      ? Math.abs((event.clientX - box.left) / box.width - 0.5) * 2
      : 1 - (event.clientY - box.top) / box.height
    position.change(Math.round(Math.min(1, Math.max(0, share)) * 100))
  }
  const handle = {
    role: 'slider' as const,
    tabIndex: draggable ? 0 : -1,
    'aria-label': `${title}: ${t.showcase.position}`,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': open,
    'aria-valuetext': t.showcase.openPct(open),
    style: { touchAction: 'none' as const },
    onPointerDown: (event: React.PointerEvent) => event.currentTarget.setPointerCapture(event.pointerId),
    onPointerMove: (event: React.PointerEvent) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event) },
    onPointerUp: position.flush,
    onPointerCancel: position.cancel,
    onKeyDown: (event: React.KeyboardEvent) => {
      const step = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 5 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -5 : 0
      if (!step) return
      event.preventDefault()
      position.change(Math.min(100, Math.max(0, open + step)))
    },
  }
  const grip = 'absolute flex items-center justify-center cursor-grab active:cursor-grabbing outline-none group'
  const bar = 'rounded-full bg-white shadow-[0_1px_8px_rgba(0,0,0,0.6)] group-focus-visible:ring-4 ring-cyan-300/70'
  const status = !cover.available ? t.unavailable
    : cover.moving ? (cover.moving > 0 ? t.showcase.opening : t.showcase.closing)
      : open === 0 ? t.showcase.closed : cover.hasPosition && open < 100 ? t.showcase.openPct(open) : t.showcase.open
  // A slat is seen edge-on when it lies flat, and covers its whole share when it is shut.
  const slatHeight = cover.tilt === null ? 1 : 1 - (tilt.shown ?? 0) * 0.0078
  const move = position.shown === cover.position ? 'transition-[height,width,top] duration-700 ease-out' : ''
  const Icon = door ? Warehouse : Blinds
  const Button = door ? HoldButton : null

  return (
    <Shell glow={door ? '#fbbf24' : '#7dd3fc'} power={cover.available ? (open / 100) * (door ? 0.7 : 0.15 + daylight * 0.6) : 0}>
      <div className="flex items-center gap-3 pr-9" title={entityId}>
        <div className="w-11 h-11 rounded-2xl border border-white/12 bg-white/8 text-sky-200 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          <p className={`text-xs truncate mt-0.5 tabular-nums ${cover.moving ? 'text-amber-200' : 'text-slate-400'}`}>{status}</p>
        </div>
        {cover.hasPosition && (
          <div className="text-right shrink-0">
            <span className="text-3xl font-bold text-white tabular-nums">{open}</span>
            <span className="text-sm text-slate-400 ml-1">%</span>
          </div>
        )}
      </div>

      <div
        ref={scene}
        className={`relative w-full h-56 @lg:h-64 overflow-hidden border-slate-300/85 shadow-[0_14px_30px_-12px_rgba(0,0,0,0.8)] ${
          door ? 'rounded-t-2xl border-x-8 border-t-8 border-slate-500/70 bg-[#0c111c]' : 'rounded-lg border-[7px]'
        } ${cover.available ? '' : 'opacity-40'}`}
      >
        {door ? (
          <>
            <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 60% 75% at 50% 0%, rgba(253,224,150,0.75), rgba(120,80,30,0.35) 55%, transparent), linear-gradient(180deg, #2a2116, #14100b 78%, #2b2723 78%)' }} />
            <svg viewBox="0 0 200 90" className="absolute bottom-3 left-1/2 -translate-x-1/2 h-[52%]" aria-hidden="true">
              <path d="M34 40 52 14Q56 8 64 8h72q8 0 12 6l18 26Z" fill="#334155" />
              <path d="M50 38 62 19q2-3 6-3h64q4 0 6 3l12 19Z" fill="#0f172a" />
              <path d="M18 50q0-12 14-12h136q14 0 14 12v20q0 6-6 6H24q-6 0-6-6Z" fill="#475569" />
              <rect x="26" y="70" width="30" height="16" rx="5" fill="#0b1120" /><rect x="144" y="70" width="30" height="16" rx="5" fill="#0b1120" />
              <rect x="26" y="48" width="28" height="9" rx="4.5" fill="#ef4444" /><rect x="146" y="48" width="28" height="9" rx="4.5" fill="#ef4444" />
              <rect x="80" y="52" width="40" height="12" rx="2" fill="#e2e8f0" />
            </svg>
          </>
        ) : (
          <>
            <SkyScene look={skyLook(weather?.state)} elevation={elevation} across={across} nowMs={nowMs} wind={0.2} scale={0.5} />
            <div className="absolute inset-y-0 left-1/2 w-[7px] -translate-x-1/2 bg-slate-300/85" />
            <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(115deg, rgba(255,255,255,0.16) 8%, transparent 24%, transparent 40%, rgba(255,255,255,0.09) 46%, transparent 58%)' }} />
          </>
        )}

        {cover.look === 'curtain' ? ([0, 1] as const).map(side => (
          <div
            key={side}
            className={`absolute inset-y-0 ${side ? 'right-0' : 'left-0'} ${move}`}
            style={{
              width: `${7 + closed * 0.43}%`,
              background: 'repeating-linear-gradient(90deg, #64748b 0, #cbd5e1 9px, #94a3b8 17px, #64748b 26px)',
              boxShadow: '0 0 18px rgba(0,0,0,0.55)',
            }}
          >
            {draggable && (
              <div {...handle} tabIndex={side ? -1 : 0} className={`${grip} inset-y-0 w-11 ${side ? '-left-5' : '-right-5'}`}>
                <span className={`${bar} w-1.5 h-14`} />
              </div>
            )}
          </div>
        )) : (
          <>
            <div className={`absolute inset-x-0 top-0 overflow-hidden ${move}`} style={{ height: `${Math.max(door ? 0 : 5, closed)}%` }}>
              <div className="absolute inset-x-0 bottom-0 h-56 @lg:h-64 flex flex-col">
                {Array.from({ length: door ? PANELS : SLATS }, (_, i) => (
                  <div key={i} className="flex-1 flex items-center">
                    {door ? (
                      <div className="w-full h-full border-b-2 border-slate-600 flex gap-3 px-4 py-2 bg-gradient-to-b from-slate-200 to-slate-400">
                        {[0, 1, 2, 3].map(cell => <span key={cell} className="flex-1 rounded-sm border border-slate-500/40 shadow-[inset_0_1px_2px_rgba(15,23,42,0.3)]" />)}
                      </div>
                    ) : (
                      <div
                        className="w-full rounded-[2px] transition-[height] duration-500"
                        style={{ height: `${slatHeight * 100}%`, background: 'linear-gradient(180deg, #f8fafc, #cbd5e1 55%, #7c8aa0)', boxShadow: '0 1px 3px rgba(2,6,23,0.55)' }}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
            {draggable && (
              <div {...handle} className={`${grip} inset-x-0 h-12 -translate-y-1/2 ${move}`} style={{ ...handle.style, top: `${Math.min(92, Math.max(8, closed))}%` }}>
                <span className={`${bar} w-16 h-2`} />
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex gap-2">
        {cover.canOpen && (Button
          ? <Button icon={ArrowUp} label={t.showcase.openAction} hint={t.showcase.hold} disabled={locked || open === 100} onHold={() => call('open_cover')} />
          : <Pill icon={ArrowUp} label={t.showcase.openAction} disabled={locked} onClick={() => call('open_cover')} />)}
        {cover.canStop && <Pill icon={Pause} label={t.showcase.stop} disabled={locked} onClick={() => call('stop_cover')} />}
        {cover.canClose && (Button
          ? <Button icon={ArrowDown} label={t.showcase.closeAction} hint={t.showcase.hold} disabled={locked || (open === 0 && !cover.moving)} onHold={() => call('close_cover')} />
          : <Pill icon={ArrowDown} label={t.showcase.closeAction} disabled={locked} onClick={() => call('close_cover')} />)}
      </div>

      {cover.canTilt && (
        <div>
          <span className="text-[11px] text-slate-400 block mb-1">{t.showcase.tilt}</span>
          <SliderControl
            label={`${title}: ${t.showcase.tilt}`} control={tilt} min={0} max={100} step={5} disabled={locked}
            track="linear-gradient(90deg, #1e293b, #94a3b8)" format={value => `${value} %`}
          />
        </div>
      )}
    </Shell>
  )
}
