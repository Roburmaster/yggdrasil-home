import { useDraftValue, type DraftValue } from '../hooks/useDraftValue'

interface SliderControlProps {
  label: string
  control: DraftValue
  min: number
  max: number
  step?: number
  disabled?: boolean
  /** CSS background of the whole track. */
  track: string
  /** Fill up to the value with this CSS background instead of showing a handle on the track. */
  fill?: string
  format: (value: number) => string
}

interface TouchSliderProps extends Omit<SliderControlProps, 'control'> {
  value: number | null
  onCommit: (value: number) => void
}

/** Large slider for wall panels. Sends when the finger rests or lifts, not for every step. */
export function TouchSlider({ value, onCommit, ...props }: TouchSliderProps) {
  return <SliderControl {...props} control={useDraftValue(value, onCommit)} />
}

/** The slider itself, for cards that show or change the same value elsewhere too. */
export function SliderControl({
  label, control, min, max, step = 1, disabled, track, fill, format,
}: SliderControlProps) {
  const { shown } = control
  const ratio = shown === null ? 0 : Math.min(1, Math.max(0, (shown - min) / (max - min)))
  // Follows the native thumb, which stays 8 px inside the track.
  const position = `calc(8px + (100% - 16px) * ${ratio})`

  return (
    <div
      className={`relative rounded-xl overflow-hidden border border-white/10 focus-within:ring-2 focus-within:ring-cyan-400/70 ${
        fill ? 'h-12' : 'h-9'
      } ${disabled ? 'opacity-40' : ''}`}
      style={{ background: track, backgroundOrigin: 'border-box' }}
    >
      {fill && shown !== null && (
        <div className="absolute inset-y-0 left-0" style={{ width: position, background: fill }}>
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full bg-slate-950/45" />
        </div>
      )}
      {!fill && shown !== null && (
        <div
          className="absolute top-1/2 w-3 h-7 -translate-x-1/2 -translate-y-1/2 rounded-md bg-white border-2 border-slate-900/70 shadow-lg"
          style={{ left: position }}
        />
      )}
      {fill && (
        <div className="absolute inset-0 flex items-center justify-end px-3 pointer-events-none">
          <span className="px-2 py-0.5 rounded-md bg-slate-950/65 text-xs font-semibold text-white tabular-nums">
            {shown === null ? '—' : format(shown)}
          </span>
        </div>
      )}
      <input
        type="range"
        aria-label={label}
        aria-valuetext={shown === null ? '—' : format(shown)}
        min={min}
        max={max}
        step={step}
        value={shown ?? min}
        disabled={disabled}
        onChange={(e) => control.change(Number(e.target.value))}
        onPointerUp={control.flush}
        // The browser took over the gesture to scroll the page: nothing was chosen.
        onPointerCancel={control.cancel}
        className="absolute inset-0 w-full h-full m-0 opacity-0 cursor-pointer touch-pan-y disabled:cursor-default"
      />
    </div>
  )
}
