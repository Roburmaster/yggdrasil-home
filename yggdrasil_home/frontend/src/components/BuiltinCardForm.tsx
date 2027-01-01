import { useState, type ReactNode } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import type { BuiltinCardInput, BuiltinCardKind, CardItem, CardWidth, DashboardCardConfig, MeterLook } from '../types/layout'
import { batterySensors, weatherEntities, weatherFor } from '../utils/clockCard'
import { looksFor } from '../utils/meterLook'

/** What can be left out of a card. */
const ITEMS: Partial<Record<BuiltinCardKind, CardItem[]>> = {
  kpi_strip: ['hour', 'today', 'voltage', 'current', 'cabinet'],
  clock: ['date', 'weather', 'forecast', 'sky', 'battery', 'power'],
}

interface BuiltinCardFormProps {
  kind: BuiltinCardKind
  /** The usual title of this card. */
  title: string
  states: Record<string, HAEntityState>
  editing: DashboardCardConfig | null
  initial: { width: CardWidth; look?: MeterLook }
  /** The size of a card that is already there is changed in the grid. */
  canChooseWidth: boolean
  /** Whether the last 24 hours of the main meter can be shown. */
  hasPowerSensor: boolean
  /** Draws the card as it will be. */
  preview: (card: DashboardCardConfig) => ReactNode
  onBack?: () => void
  onSave: (input: BuiltinCardInput) => void
}

/** Choose the type, title, size and content of a built-in card, both when it is added and later. */
export function BuiltinCardForm({ canChooseWidth, kind, title, states, editing, initial, hasPowerSensor, preview, onBack, onSave }: BuiltinCardFormProps) {
  const { t } = useLanguage()
  const looks = looksFor(kind, hasPowerSensor)
  const [look, setLook] = useState<MeterLook | undefined>(editing?.look ?? initial.look ?? looks[0])
  const [customTitle, setCustomTitle] = useState(editing?.customTitle ?? '')
  const [width, setWidth] = useState<CardWidth>(initial.width)
  const [hiddenItems, setHiddenItems] = useState<CardItem[]>(editing?.hiddenItems ?? [])
  const [weatherId, setWeatherId] = useState(editing?.weatherId ?? '')
  const [batteryId, setBatteryId] = useState(editing?.batteryId ?? '')
  const [showHourUse, setShowHourUse] = useState(editing?.showHourUse ?? false)
  const items = ITEMS[kind] ?? []
  const canShowHourUse = kind === 'power_gauge' || kind === 'power_throttle' || kind === 'forecast_gauge'
  const nameOf = (id: string) => String(states[id]?.attributes.friendly_name ?? id)
  const names: Record<CardItem, string> = {
    ...t.clock.items, power: t.powerNow,
    hour: t.thisHour, today: t.todayUsage, voltage: t.voltage, current: t.current1Phase, cabinet: t.cabinetTemp,
  }
  const input: BuiltinCardInput = {
    builtinKind: kind,
    width,
    ...(customTitle.trim() && { customTitle: customTitle.trim() }),
    ...(look && { look }),
    ...(hiddenItems.length > 0 && { hiddenItems }),
    ...(canShowHourUse && showHourUse && { showHourUse }),
    ...(weatherId && { weatherId }),
    ...(batteryId && { batteryId }),
  }
  const select = 'mt-1 w-full min-h-11 rounded-xl bg-slate-950 border border-slate-700 px-3 text-sm text-white focus:outline-none focus:border-cyan-500'
  // A chosen entity stays in the list, even when Home Assistant does not have it right now.
  const withChosen = (ids: string[], chosen: string) => (chosen && !ids.includes(chosen) ? [chosen, ...ids] : ids)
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
        {canChooseWidth && <div role="group" aria-label={t.cardWidthLabel}>
          <span className="text-xs text-slate-400 block mb-1">{t.cardWidthLabel}</span>
          <div className="grid grid-cols-2 gap-2">
            {(['half', 'full'] as const).map(item => (
              <button key={item} type="button" aria-pressed={item === width} onClick={() => setWidth(item)} className={choice(item === width)}>
                {item === 'half' ? t.widthHalf : t.widthFull}
              </button>
            ))}
          </div>
        </div>}
      </div>
      {items.length > 0 && (
        <div role="group" aria-label={t.cardForm.show}>
          <span className="text-xs text-slate-400 block mb-1.5">{t.cardForm.show}</span>
          <div className="flex flex-wrap gap-2">
            {items.map(item => {
              const shown = !hiddenItems.includes(item)
              return (
                <button
                  key={item} type="button" aria-pressed={shown}
                  // At least one key figure stays.
                  disabled={kind === 'kpi_strip' && shown && hiddenItems.length === items.length - 1}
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
      {canShowHourUse && (
        <div role="group" aria-label={t.cardForm.show}>
          <span className="text-xs text-slate-400 block mb-1.5">{t.cardForm.show}</span>
          <button type="button" aria-pressed={showHourUse} onClick={() => setShowHourUse(old => !old)} className={choice(showHourUse)}>
            {t.cardForm.hourUse}
          </button>
        </div>
      )}
      {kind === 'clock' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-slate-400">
            {t.clock.weatherFrom}
            <select value={weatherId} onChange={event => setWeatherId(event.target.value)} className={select}>
              <option value="">{weatherFor(states) ? t.clock.automatic(nameOf(weatherFor(states))) : t.clock.noWeather}</option>
              {withChosen(weatherEntities(states).map(entity => entity.entity_id), weatherId).map(id => <option key={id} value={id}>{nameOf(id)}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            {t.clock.batteryFrom}
            <select value={batteryId} onChange={event => setBatteryId(event.target.value)} className={select}>
              <option value="">{t.clock.thisDevice}</option>
              {withChosen(batterySensors(states).map(entity => entity.entity_id), batteryId).map(id => <option key={id} value={id}>{nameOf(id)}</option>)}
            </select>
          </label>
          {!batteryId && !hiddenItems.includes('battery') && <p className="sm:col-span-2 text-xs text-slate-400">{t.clock.batteryHint}</p>}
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
