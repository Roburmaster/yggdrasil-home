import type { LucideIcon } from 'lucide-react'

interface DeviceCardHeaderProps {
  icon: LucideIcon
  title: string
  status: string
  entityId: string
  isOn: boolean
  /** CSS color of the device when it is on. */
  color: string
  disabled: boolean
  onToggle: () => void
}

/** Icon, name, status and power switch for devices that can be turned on and off. */
export function DeviceCardHeader({
  icon: Icon, title, status, entityId, isOn, color, disabled, onToggle,
}: DeviceCardHeaderProps) {
  return (
    <div className="flex items-center gap-3 pr-9">
      <div
        className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
          isOn ? '' : 'bg-slate-800/80 border-slate-700 text-slate-500'
        }`}
        style={
          isOn
            ? {
                color,
                borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
                background: `color-mix(in srgb, ${color} 18%, transparent)`,
                boxShadow: `0 0 22px -4px color-mix(in srgb, ${color} 60%, transparent)`,
              }
            : undefined
        }
      >
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1" title={entityId}>
        <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
        <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">{status}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-label={title}
        disabled={disabled}
        onClick={onToggle}
        className="h-11 px-1 flex items-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-default"
      >
        <span
          className={`w-12 h-7 rounded-full border p-0.5 flex transition-colors ${
            isOn ? 'bg-emerald-500/70 border-emerald-400/50 justify-end' : 'bg-slate-800 border-slate-600 justify-start'
          }`}
        >
          <span className="w-5.5 h-5.5 rounded-full bg-white shadow" />
        </span>
      </button>
    </div>
  )
}
