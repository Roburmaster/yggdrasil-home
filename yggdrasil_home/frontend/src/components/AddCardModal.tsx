import { useMemo, useState } from 'react'
import {
  Activity,
  Award,
  Cpu,
  Flame,
  Gauge,
  LayoutGrid,
  Plus,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import type { BuiltinCardKind, CardWidth, CustomEntityStyle, DashboardCardConfig } from '../types/layout'

interface AddCardModalProps {
  open: boolean
  onClose: () => void
  states: Record<string, HAEntityState>
  existingCards: DashboardCardConfig[]
  onAddBuiltin: (kind: BuiltinCardKind, width: CardWidth) => void
  onAddEntity: (
    entityId: string,
    style: CustomEntityStyle,
    width: CardWidth,
    customTitle?: string,
    gaugeMax?: number
  ) => void
}

const TOGGLE_DOMAINS = new Set(['switch', 'light', 'input_boolean', 'fan', 'automation'])

export function AddCardModal({
  open,
  onClose,
  states,
  existingCards,
  onAddBuiltin,
  onAddEntity,
}: AddCardModalProps) {
  const { t } = useLanguage()
  const [tab, setTab] = useState<'builtin' | 'entity'>('builtin')
  const [query, setQuery] = useState('')
  const [selectedEntityId, setSelectedEntityId] = useState<string>('')
  const [entityStyle, setEntityStyle] = useState<CustomEntityStyle>('stat')
  const [customTitle, setCustomTitle] = useState('')
  const [gaugeMax, setGaugeMax] = useState('3000')
  const [width, setWidth] = useState<CardWidth>('half')

  const existingBuiltins = useMemo(
    () => new Set(existingCards.filter((c) => c.type === 'builtin').map((c) => c.builtinKind)),
    [existingCards]
  )

  const builtinCatalog: Array<{
    kind: BuiltinCardKind
    title: string
    desc: string
    defaultWidth: CardWidth
    icon: typeof Zap
  }> = [
    { kind: 'power_gauge', title: t.powerNow, desc: t.powerNowSub, defaultWidth: 'half', icon: Zap },
    { kind: 'forecast_gauge', title: t.hourlyForecast, desc: t.elviaSub, defaultWidth: 'half', icon: Gauge },
    { kind: 'kpi_strip', title: t.kpiRowTitle, desc: `${t.thisHour}, ${t.todayUsage}, ${t.voltage}, ${t.current1Phase}`, defaultWidth: 'full', icon: LayoutGrid },
    { kind: 'power_chart', title: t.powerHistory, desc: '6t / 12t / 24t + TV-rom ovn', defaultWidth: 'half', icon: Activity },
    { kind: 'effektvakt', title: t.effektvaktTitle, desc: t.panelHeaterTvRoom, defaultWidth: 'half', icon: Flame },
    { kind: 'elvia', title: t.elviaTitle, desc: t.elviaSub, defaultWidth: 'half', icon: Award },
    { kind: 'additional_entities', title: t.additionalTitle, desc: t.additionalSub, defaultWidth: 'half', icon: Cpu },
    { kind: 'consumers_mini', title: t.liveFlowTitle, desc: t.topConsumersTitle, defaultWidth: 'full', icon: Sparkles },
  ]

  const filteredEntities = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = Object.values(states)
    const matched = all.filter((e) => {
      if (!q) return true
      const name = String(e.attributes.friendly_name ?? '').toLowerCase()
      return e.entity_id.toLowerCase().includes(q) || name.includes(q)
    })
    return matched.sort((a, b) => a.entity_id.localeCompare(b.entity_id)).slice(0, 60)
  }, [states, query])

  if (!open) return null

  const handleSelectEntity = (e: HAEntityState) => {
    setSelectedEntityId(e.entity_id)
    setCustomTitle(String(e.attributes.friendly_name ?? ''))
    const domain = e.entity_id.split('.')[0] ?? ''
    if (domain === 'climate') {
      setEntityStyle('climate')
    } else if (TOGGLE_DOMAINS.has(domain)) {
      setEntityStyle('toggle')
    } else {
      setEntityStyle('stat')
    }
    const unit = String(e.attributes.unit_of_measurement ?? '')
    if (unit === 'W') setGaugeMax('3000')
    else if (unit === '°C') setGaugeMax('40')
    else if (unit === '%') setGaugeMax('100')
    else setGaugeMax('10')
  }

  const handleConfirmEntity = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedEntityId) return
    onAddEntity(
      selectedEntityId,
      entityStyle,
      width,
      customTitle,
      entityStyle === 'gauge' ? Number.parseFloat(gaugeMax) : undefined
    )
    setSelectedEntityId('')
    setCustomTitle('')
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <Plus className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">{t.addCardTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Fanevelger */}
        <div className="px-5 pt-4 shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('builtin')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tab === 'builtin'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.builtinCardsTab}
            </button>
            <button
              type="button"
              onClick={() => setTab('entity')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tab === 'entity'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.haEntityCardsTab} ({Object.keys(states).length})
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {tab === 'builtin' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {builtinCatalog.map((item) => {
                const Icon = item.icon
                const exists = existingBuiltins.has(item.kind)
                return (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => {
                      onAddBuiltin(item.kind, item.defaultWidth)
                      onClose()
                    }}
                    className="rounded-xl p-3.5 bg-slate-900/75 hover:bg-slate-800/80 border border-slate-800 hover:border-cyan-500/40 text-left transition flex items-start gap-3 cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white truncate">{item.title}</span>
                        {exists && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                            {t.alreadyInView}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{item.desc}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            <form onSubmit={handleConfirmEntity} className="flex flex-col gap-4">
              {/* Søk i alle HA-entiteter */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.searchEntitiesPlaceholder}
                  className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Entitetsliste */}
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/70">
                {filteredEntities.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">{t.noEntitiesMatch}</div>
                ) : (
                  filteredEntities.map((e) => {
                    const selected = selectedEntityId === e.entity_id
                    const unit = String(e.attributes.unit_of_measurement ?? '')
                    return (
                      <button
                        key={e.entity_id}
                        type="button"
                        onClick={() => handleSelectEntity(e)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                          selected ? 'bg-cyan-500/15 text-white' : 'hover:bg-slate-900/80 text-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {String(e.attributes.friendly_name ?? e.entity_id)}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">{e.entity_id}</div>
                        </div>
                        <span className="text-xs font-semibold text-cyan-300 tabular-nums shrink-0">
                          {e.state} {unit}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>

              {/* Konfigurasjon av valgt entitet */}
              {selectedEntityId && (
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 flex flex-col gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">{t.customTitleLabel}</label>
                      <input
                        type="text"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">{t.cardStyleLabel}</label>
                      <select
                        value={entityStyle}
                        onChange={(e) => setEntityStyle(e.target.value as CustomEntityStyle)}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                      >
                        <option value="stat">{t.styleStat}</option>
                        <option value="gauge">{t.styleGauge}</option>
                        <option value="toggle">{t.styleToggle}</option>
                        <option value="climate">{t.styleClimate}</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {entityStyle === 'gauge' && (
                      <div>
                        <label className="text-xs text-slate-400 block mb-1">{t.customMaxLabel}</label>
                        <input
                          type="number"
                          value={gaugeMax}
                          onChange={(e) => setGaugeMax(e.target.value)}
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                    )}
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">{t.cardWidthLabel}</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setWidth('half')}
                          className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                            width === 'half'
                              ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                              : 'bg-slate-950 border-slate-700 text-slate-400'
                          }`}
                        >
                          {t.widthHalf}
                        </button>
                        <button
                          type="button"
                          onClick={() => setWidth('full')}
                          className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                            width === 'full'
                              ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                              : 'bg-slate-950 border-slate-700 text-slate-400'
                          }`}
                        >
                          {t.widthFull}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition cursor-pointer"
                    >
                      {t.addToViewBtn}
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
