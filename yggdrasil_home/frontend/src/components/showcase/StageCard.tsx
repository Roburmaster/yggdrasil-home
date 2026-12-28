import { useState } from 'react'
import { Music, Pause, Play, Power, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useDraftValue } from '../../hooks/useDraftValue'
import { useLanguage } from '../../i18n/LanguageContext'
import { canControl } from '../../services/serverSync'
import { clock, mediaInfo } from '../../utils/showcase'
import { SliderControl } from '../TouchSlider'
import { Shell, useShowcase, type ShowcaseCardProps } from './parts'

/** Media player lit by the cover art of what is playing. */
export function StageCard({ entityId, title }: ShowcaseCardProps) {
  const { t } = useLanguage()
  const { states, nowMs, onCallService, assetUrl } = useShowcase()
  const media = mediaInfo(states[entityId], nowMs)
  const locked = !media.available || !canControl(entityId)
  const call = (service: string, data: Record<string, unknown> = {}) => onCallService('media_player', service, data, entityId)
  const volume = useDraftValue(media.volume, value => call('volume_set', { volume_level: value / 100 }))
  const position = useDraftValue(media.position, value => call('media_seek', { seek_position: value }))
  const [broken, setBroken] = useState<string | null>(null)
  const address = media.isOn && media.picture ? assetUrl(media.picture) : null
  const art = address !== broken ? address : null
  // Without cover art, every title gets its own colors.
  const seed = [...(media.album ?? media.title ?? title)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7)
  const painted = `linear-gradient(135deg, hsl(${seed} 75% 52%), hsl(${(seed + 70) % 360} 70% 32%))`
  const glow = `hsl(${seed} 75% 60%)`
  const round = 'rounded-full flex items-center justify-center transition active:scale-90 cursor-pointer disabled:opacity-35 disabled:cursor-default'

  return (
    <Shell
      glow={art ? '#e2e8f0' : glow}
      power={media.playing ? 0.7 : media.isOn ? 0.25 : 0}
      backdrop={media.isOn && (
        <div aria-hidden="true" className={`absolute inset-0 transition-opacity duration-700 ${media.playing ? 'opacity-65' : 'opacity-30'}`}>
          <div className="absolute -inset-10 blur-2xl saturate-150 bg-cover bg-center" style={{ backgroundImage: art ? `url(${JSON.stringify(art)})` : painted }} />
          <div className="absolute inset-0 bg-slate-950/55" />
        </div>
      )}
    >
      <div className="flex items-center gap-3 pr-9">
        <div className="min-w-0 flex-1" title={entityId}>
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          <p className="text-xs text-slate-300 truncate mt-0.5">
            {!media.available ? t.unavailable : !media.isOn ? t.off : [media.playing ? t.showcase.playing : t.showcase.paused, media.source].filter(Boolean).join(' · ')}
          </p>
        </div>
        {(media.isOn ? media.canTurnOff : media.canTurnOn) && (
          <button type="button" role="switch" aria-checked={media.isOn} aria-label={title} disabled={locked}
            onClick={() => call(media.isOn ? 'turn_off' : 'turn_on')}
            className={`w-11 h-11 border border-white/15 bg-slate-950/40 ${media.isOn ? 'text-white' : 'text-slate-400'} ${round}`}>
            <Power className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="flex-1 flex flex-col @lg:flex-row items-center gap-5 @lg:gap-7">
        <div className={`relative w-44 @lg:w-52 aspect-square shrink-0 rounded-2xl overflow-hidden transition-all duration-500 shadow-[0_24px_50px_-14px_rgba(0,0,0,0.85)] ${media.playing ? '' : 'scale-94 saturate-50'} ${media.isOn ? '' : 'opacity-40'}`}
          style={{ background: painted }}>
          {art
            ? <img src={art} alt="" onError={() => setBroken(art)} className="w-full h-full object-cover" />
            : <Music className="absolute inset-0 m-auto w-16 h-16 text-white/70" />}
          {media.playing && (
            <div className="absolute left-2.5 bottom-2.5 h-7 px-2 rounded-lg bg-slate-950/65 flex items-end gap-[3px] py-1.5" aria-hidden="true">
              {[0, 1, 2, 3].map(i => <span key={i} className="showcase-bar w-[3px] h-full rounded-full bg-white" style={{ animationDelay: `${-i * 370}ms`, animationDuration: `${620 + i * 130}ms` }} />)}
            </div>
          )}
        </div>

        <div className="w-full min-w-0 flex-1 flex flex-col gap-4">
          <div className="text-center @lg:text-left min-w-0">
            <div className="text-xl font-bold text-white line-clamp-2 leading-tight">{media.title ?? (media.isOn ? t.showcase.nothing : t.off)}</div>
            {media.artist && <div className="text-sm text-slate-200 truncate mt-1">{media.artist}</div>}
          </div>

          {media.duration !== null && position.shown !== null && (
            <div>
              <div className="relative h-6 flex items-center">
                <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full rounded-full bg-white" style={{ width: `${(position.shown / media.duration) * 100}%` }} />
                </div>
                {media.canSeek && (
                  <input type="range" aria-label={t.showcase.seek} min={0} max={Math.round(media.duration)} value={Math.round(position.shown)}
                    aria-valuetext={clock(position.shown)} disabled={locked}
                    onChange={event => position.change(Number(event.target.value))} onPointerUp={position.flush} onPointerCancel={position.cancel}
                    className="absolute inset-0 w-full h-full m-0 opacity-0 cursor-pointer touch-pan-y" />
                )}
              </div>
              <div className="flex justify-between text-[11px] text-slate-200 tabular-nums"><span>{clock(position.shown)}</span><span>{clock(media.duration)}</span></div>
            </div>
          )}

          <div className="flex items-center justify-center @lg:justify-start gap-4">
            {media.canPrevious && <button type="button" aria-label={t.showcase.previous} disabled={locked || !media.isOn} onClick={() => call('media_previous_track')} className={`w-12 h-12 text-white hover:bg-white/10 ${round}`}><SkipBack className="w-6 h-6 fill-current" /></button>}
            {media.canPlay && (
              <button type="button" aria-label={media.playing ? t.showcase.pause : t.showcase.play} disabled={locked || !media.isOn}
                onClick={() => call(media.playing ? 'media_pause' : 'media_play')}
                className={`w-16 h-16 bg-white text-slate-950 shadow-xl ${round}`}>
                {media.playing ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-1" />}
              </button>
            )}
            {media.canNext && <button type="button" aria-label={t.showcase.next} disabled={locked || !media.isOn} onClick={() => call('media_next_track')} className={`w-12 h-12 text-white hover:bg-white/10 ${round}`}><SkipForward className="w-6 h-6 fill-current" /></button>}
          </div>

          {(media.canVolume || media.canMute) && media.isOn && (
            <div className="flex items-center gap-2">
              {media.canMute && (
                <button type="button" aria-label={t.showcase.mute} aria-pressed={media.muted} disabled={locked}
                  onClick={() => call('volume_mute', { is_volume_muted: !media.muted })} className={`w-11 h-11 shrink-0 text-white hover:bg-white/10 ${round}`}>
                  {media.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                </button>
              )}
              {media.canVolume && (
                <div className="flex-1">
                  <SliderControl label={`${title}: ${t.showcase.volume}`} control={volume} min={0} max={100} disabled={locked}
                    track="rgb(2 6 23 / 0.5)" fill={media.muted ? 'rgba(148,163,184,0.35)' : 'linear-gradient(90deg, rgba(255,255,255,0.25), rgba(255,255,255,0.8))'} format={value => `${value} %`} />
                </div>
              )}
            </div>
          )}
          {media.sources.length > 1 && media.isOn && (
            <select aria-label={t.showcase.source} value={media.source ?? ''} disabled={locked} onChange={event => call('select_source', { source: event.target.value })}
              className="w-full h-11 rounded-xl bg-slate-950/60 border border-white/12 px-3 text-sm text-white focus:outline-none focus:border-cyan-500">
              <option value="" disabled>{t.showcase.source}</option>
              {media.sources.map(source => <option key={source} value={source}>{source}</option>)}
            </select>
          )}
        </div>
      </div>
    </Shell>
  )
}
