import { useState, type ReactNode } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { BuiltinCardInput, BuiltinCardKind, CardWidth, DashboardCardConfig, KpiItem, MeterLook } from '../types/layout'
import { looksFor } from '../utils/meterLook'

const KPI_ITEMS: KpiItem[] = ['hour', 'today', 'voltage', 'current', 'cabinet']

interface BuiltinCardFormProps {
  kind: BuiltinCardKind
  /** The usual title of this card. */
  title: string
  editing: DashboardCardConfig | null
  initial: { width: CardWidth; look?: MeterLook }
  /** Whether the last 24 hours of the main meter can be shown. */
  hasPowerSensor: boolean
  /** Draws the card as it will be. */
  preview: (card: DashboardCardConfig) => ReactNode
  onBack?: () => void
  onSave: (input: BuiltinCardInput) => void
}

/** Choose the type, title, size and content of a built-in card, both when it is added and later. */
export function BuiltinCardForm({ kind, title, editing, initial, hasPowerSensor, preview, onBack, onSave }: BuiltinCardFormProps) {
  const { t } = useLanguage()
  const looks = looksFor(kind, hasPowerSensor)
  const [look, setLook] = useState<MeterLook | undefined>(editing?.look ?? initial.look ?? looks[0])
  const [customTitle, setCustomTitle] = useState(editing?.customTitle ?? '')
  const [width, setWidth] = useState<CardWidth>(initial.width)
  const [hiddenItems, setHiddenItems] = useState<KpiItem[]>(editing?.hiddenItems ?? [])
  const names: Record<KpiItem, string> = {
    hour: t.thisHour, today: t.todayUsage, voltage: t.voltage, current: t.current1Phase, cabinet: t.cabinetTemp,
  }
  const input: BuiltinCardInput = {
    builtinKind: kind,
    width,
    ...(customTitle.trim() && { customTitle: customTitle.trim() }),
    ...(look && { look }),
    ...(hiddenItems.length > 0 && { hiddenItems }),
  }
  const choice = (active: boolean) =>
    `min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-default ${
      active ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-100' : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
    }`

  return (
    <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); onSave(input) }}>
      {onBack && (
        <button type="button" onClick={onBack} className="self-start min-h-9 flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer">
          <ArrowLeft className="w-4 h-4" />{t.cardForm.back}
        </button>
      )}
      {looks.length > 0 && (
        <div role="group" aria-label={t.cardStyleLabel}>
          <span className="text-xs text-slate-400 block mb-1.5">{t.cardStyleLabel}</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {looks.map(item => (
              <button key={item} type="button" aria-pressed={item === look} onClick={() => setLook(item)} className={choice(item === look)}>
                {t.cardForm.looks[item]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-slate-400">
          {t.customTitleLabel}
          <input
            type="text" value={customTitle} placeholder={title} maxLength={80} onChange={event => setCustomTitle(event.target.value)}
            className="mt-1 w-full min-h-11 rounded-xl bg-slate-950 border border-slate-700 px-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </label>
        <div role="group" aria-label={t.cardWidthLabel}>
          <span className="text-xs text-slate-400 block mb-1">{t.cardWidthLabel}</span>
          <div className="grid grid-cols-2 gap-2">
            {(['half', 'full'] as const).map(item => (
              <button key={item} type="button" aria-pressed={item === width} onClick={() => setWidth(item)} className={choice(item === width)}>
                {item === 'half' ? t.widthHalf : t.widthFull}
              </button>
            ))}
          </div>
        </div>
      </div>
      {kind === 'kpi_strip' && (
        <div role="group" aria-label={t.cardForm.show}>
          <span className="text-xs text-slate-400 block mb-1.5">{t.cardForm.show}</span>
          <div className="flex flex-wrap gap-2">
            {KPI_ITEMS.map(item => {
              const shown = !hiddenItems.includes(item)
              return (
                <button
                  key={item} type="button" aria-pressed={shown}
                  // At least one number stays.
                  disabled={shown && hiddenItems.length === KPI_ITEMS.length - 1}
                  onClick={() => setHiddenItems(old => (shown ? [...old, item] : old.filter(other => other !== item)))}
                  className={choice(shown)}
                >
                  {names[item]}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div>
        <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
        <div inert className="flex flex-col pointer-events-none">{preview({ ...input, id: 'preview', type: 'builtin' })}</div>
      </div>
      <button type="submit" className="sticky bottom-0 min-h-11 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer">
        <Check className="w-4 h-4" />{editing ? t.sensor.saveCard : t.addCard}
      </button>
    </form>
  )
}
