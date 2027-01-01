import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  Award,
  Clock,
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
import type {
  BuiltinCardInput, BuiltinCardKind, CardWidth, MeterLook, CustomEntityStyle, DashboardCardConfig, EntityCardInput, SensorGraph, ShowcaseStyle,
} from '../types/layout'
import type { HAStructureSnapshot } from '../utils/haFloorplanImport'
import {
  cardEntityIds, DEFAULT_GRAPH_HOURS, GRAPH_HOURS, isNumericSensor, MAX_CARD_SENSORS, sensorLabels, siblingSensors, suggestedTitle,
} from '../utils/sensors'
import { lookOf, looksFor } from '../utils/meterLook'
import { isShowcase, showcaseStyleFor } from '../utils/showcase'
import { BuiltinCardForm } from './BuiltinCardForm'
import { CompactLightButton } from './CompactLightButton'
import { LazyShowcase } from './LazyShowcase'
import { MeterCard } from './MeterCard'
import { ShowcaseGallery } from './ShowcaseGallery'
import { PowerThrottleCard } from './PowerThrottleCard'
import { RoomCardForm } from './RoomCardForm'
import { SensorCard, type LoadSensorHistory } from './SensorCard'
import type { ShowcaseContext } from './showcase/parts'
import { formatNumberNb, parseNumericState } from '../utils/format'

interface AddCardModalProps {
  /** The entity card to change, or null to add a new card. */
  editing: DashboardCardConfig | null
  onClose: () => void
  states: Record<string, HAEntityState>
  existingCards: DashboardCardConfig[]
  onSaveBuiltin: (input: BuiltinCardInput) => void
  previewBuiltin: (card: DashboardCardConfig) => ReactNode
  hasPowerSensor: boolean
  onSaveEntity: (input: EntityCardInput) => void
  fetchHaStructure: () => Promise<HAStructureSnapshot | null>
  loadHistory: LoadSensorHistory
  showcase: ShowcaseContext
}

function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="text-xs text-slate-400 block mb-1">{label}</span>
      <div className="flex gap-1.5">
        {options.map(([option, name]) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
              option === value
                ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                : 'bg-slate-950 border-slate-700 text-slate-400'
            }`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

const TOGGLE_DOMAINS = new Set(['switch', 'light', 'input_boolean', 'fan', 'automation'])

export function AddCardModal({
  editing,
  onClose,
  states,
  existingCards,
  onSaveBuiltin,
  previewBuiltin,
  hasPowerSensor,
  onSaveEntity,
  fetchHaStructure,
  loadHistory,
  showcase,
}: AddCardModalProps) {
  const { t, locale } = useLanguage()
  const [tab, setTab] = useState<'builtin' | 'entity' | 'room'>(
    editing ? (editing.entityStyle === 'room' ? 'room' : 'entity') : 'builtin'
  )
  const [query, setQuery] = useState('')
  /** The built-in card that is being set up. */
  const [builtin, setBuiltin] = useState<{ kind: BuiltinCardKind; width: CardWidth; look?: MeterLook } | null>(
    editing?.type === 'builtin' && editing.builtinKind
      ? { kind: editing.builtinKind, width: editing.width, ...(looksFor(editing.builtinKind, true).length > 0 && { look: lookOf(editing) }) }
      : null
  )
  /** Chosen in the gallery: only devices that fit this card are listed. */
  const [wanted, setWanted] = useState<ShowcaseStyle | null>(null)
  const [selected, setSelected] = useState<string[]>(() => (editing ? cardEntityIds(editing) : []))
  const [entityStyle, setEntityStyle] = useState<CustomEntityStyle>(editing?.entityStyle ?? 'stat')
  // Null until the user types a title, so the suggestion can follow the chosen measurements.
  const [typedTitle, setTypedTitle] = useState<string | null>(() => {
    if (!editing?.customTitle) return null
    return editing.customTitle === suggestedTitle(cardEntityIds(editing), states, null) ? null : editing.customTitle
  })
  const [gaugeMax, setGaugeMax] = useState(String(editing?.gaugeMax ?? 3000))
  const [width, setWidth] = useState<CardWidth>(editing?.width ?? 'half')
  const [compactButton, setCompactButton] = useState(Boolean(editing?.compactButton))
  const [graph, setGraph] = useState<SensorGraph>(editing?.graph ?? 'large')
  const [graphHours, setGraphHours] = useState<number>(editing?.graphHours ?? DEFAULT_GRAPH_HOURS)
  const [structure, setStructure] = useState<HAStructureSnapshot | null>(null)
  const [previewNow] = useState(Date.now)

  useEffect(() => {
    let stale = false
    void fetchHaStructure().then((result) => { if (!stale) setStructure(result) })
    return () => { stale = true }
  }, [fetchHaStructure])

  const primary = selected[0] ?? ''
  const suggestion = suggestedTitle(selected, states, structure)
  const customTitle = typedTitle ?? suggestion
  const combinable = entityStyle === 'stat' && (selected.length > 1 || isNumericSensor(states[primary]))
  const showcaseStyle = primary ? showcaseStyleFor(primary, states[primary]) : null
  const siblings = useMemo(
    () => (combinable ? siblingSensors(primary, states, structure) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [combinable, primary, structure]
  )
  const names = (ids: string[]) =>
    sensorLabels(ids.map((id) => states[id] ?? {
      entity_id: id, state: 'unavailable', attributes: {}, last_changed: '', last_updated: '',
    }), t.sensor.classes)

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
    { kind: 'power_throttle', title: t.powerThrottleTitle, desc: t.powerThrottleDesc, defaultWidth: 'full', icon: Zap },
    { kind: 'forecast_gauge', title: t.hourlyForecast, desc: t.elviaSub, defaultWidth: 'half', icon: Gauge },
    { kind: 'kpi_strip', title: t.kpiRowTitle, desc: `${t.thisHour}, ${t.todayUsage}, ${t.voltage}, ${t.current1Phase}`, defaultWidth: 'full', icon: LayoutGrid },
    { kind: 'power_chart', title: t.powerHistory, desc: '6t / 12t / 24t + TV-rom ovn', defaultWidth: 'half', icon: Activity },
    { kind: 'effektvakt', title: t.effektvaktTitle, desc: t.panelHeaterTvRoom, defaultWidth: 'half', icon: Flame },
    { kind: 'elvia', title: t.elviaTitle, desc: t.elviaSub, defaultWidth: 'half', icon: Award },
    { kind: 'additional_entities', title: t.additionalTitle, desc: t.additionalSub, defaultWidth: 'half', icon: Cpu },
    { kind: 'clock', title: t.clock.title, desc: t.clock.desc, defaultWidth: 'half', icon: Clock },
    { kind: 'consumers_mini', title: t.liveFlowTitle, desc: t.topConsumersTitle, defaultWidth: 'full', icon: Sparkles },
  ]

  const filteredEntities = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = Object.values(states)
    const matched = all.filter((e) => {
      if (wanted && showcaseStyleFor(e.entity_id, e) !== wanted) return false
      if (!q) return true
      const name = String(e.attributes.friendly_name ?? '').toLowerCase()
      return e.entity_id.toLowerCase().includes(q) || name.includes(q)
    })
    return matched.sort((a, b) => a.entity_id.localeCompare(b.entity_id)).slice(0, 60)
  }, [states, query, wanted])

  const toggleSensor = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : prev.length < MAX_CARD_SENSORS ? [...prev, id] : prev
    )
  }

  const handleSelectEntity = (e: HAEntityState) => {
    if (selected.includes(e.entity_id) || (combinable && isNumericSensor(e))) {
      toggleSensor(e.entity_id)
      return
    }
    setSelected([e.entity_id])
    setTypedTitle(null)
    if (!e.entity_id.startsWith('light.')) setCompactButton(false)
    const domain = e.entity_id.split('.')[0] ?? ''
    if (wanted) {
      setEntityStyle(wanted)
    } else if (domain === 'climate') {
      setEntityStyle('climate')
    } else if (TOGGLE_DOMAINS.has(domain)) {
      setEntityStyle('toggle')
    } else {
      // Weather, media players and covers have no standard card of their own.
      const style = showcaseStyleFor(e.entity_id, e)
      setEntityStyle(style && style !== 'orbit' ? style : 'stat')
    }
    const unit = String(e.attributes.unit_of_measurement ?? '')
    if (unit === 'W') setGaugeMax('3000')
    else if (unit === 'kW') setGaugeMax('8')
    else if (unit === '°C') setGaugeMax('40')
    else if (unit === '%') setGaugeMax('100')
    else setGaugeMax('10')
  }

  const isLightButtonCapable = primary.startsWith('light.') && (entityStyle === 'toggle' || entityStyle === 'aura')
  const max = Number.parseFloat(gaugeMax)
  const input: EntityCardInput = {
    entityId: primary,
    entityStyle,
    width,
    customTitle: customTitle.trim() || undefined,
    ...(isLightButtonCapable && compactButton ? { compactButton: true } : {}),
    ...((entityStyle === 'gauge' || entityStyle === 'core' || entityStyle === 'throttle') && max > 0 && { gaugeMax: max }),
    ...(combinable && {
      ...(selected.length > 1 && { extraEntityIds: selected.slice(1) }),
      graph,
      graphHours,
    }),
  }

  const handleConfirmEntity = (e: React.FormEvent) => {
    e.preventDefault()
    if (!primary) return
    onSaveEntity(input)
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
            <h2 className="text-base font-semibold text-white">{editing ? t.sensor.editTitle : t.addCardTitle}</h2>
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
        {!editing && <div className="px-5 pt-4 shrink-0">
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => { setBuiltin(null); setTab('builtin') }}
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
              onClick={() => { setBuiltin(null); setWanted(null); setTab('entity') }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tab === 'entity'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.haEntityCardsTab} ({Object.keys(states).length})
            </button>
            <button
              type="button"
              onClick={() => { setBuiltin(null); setTab('room') }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tab === 'room'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.showcase.tab}
            </button>
          </div>
        </div>}

        <div className="p-5 overflow-y-auto flex-1">
          {builtin ? (
            <BuiltinCardForm
              canChooseWidth={!editing}
              key={builtin.kind}
              kind={builtin.kind}
              title={builtin.kind === 'power_throttle' ? t.powerNow : builtinCatalog.find((item) => item.kind === builtin.kind)?.title ?? ''}
              states={states}
              editing={editing}
              initial={builtin}
              hasPowerSensor={hasPowerSensor}
              preview={previewBuiltin}
              onBack={editing ? undefined : () => setBuiltin(null)}
              onSave={(input) => {
                onSaveBuiltin(input)
                onClose()
              }}
            />
          ) : tab === 'builtin' ? (
            <div className="flex flex-col gap-5">
            <ShowcaseGallery
              states={states}
              onPickClock={() => setBuiltin({ kind: 'clock', width: 'half' })}
              onPickCore={() => setBuiltin({ kind: 'power_gauge', width: 'half', look: 'core' })}
              onPick={(style) => {
                if (style === 'room') return setTab('room')
                setWanted(style)
                setSelected([])
                setTypedTitle(null)
                setQuery('')
                setTab('entity')
              }}
            />
            <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">{t.showcase.modules}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {builtinCatalog.map((item) => {
                const Icon = item.icon
                const exists = existingBuiltins.has(item.kind)
                return (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => {
                      setBuiltin({
                        kind: item.kind, width: item.defaultWidth,
                        ...(item.kind === 'power_throttle' && { look: 'throttle' }),
                      })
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
            </section>
            </div>
          ) : tab === 'room' ? (
            <RoomCardForm
              editing={editing}
              structure={structure}
              context={showcase}
              onSave={(room) => {
                onSaveEntity(room)
                onClose()
              }}
            />
          ) : (
            <form onSubmit={handleConfirmEntity} className="flex flex-col gap-4">
              {wanted && (
                <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span>{t.showcase.onlyFor(t.showcase.styles[wanted])}</span>
                  <button
                    type="button"
                    onClick={() => setWanted(null)}
                    className="min-h-8 px-2.5 rounded-lg border border-slate-700 text-slate-200 hover:border-slate-500 cursor-pointer"
                  >
                    {t.showcase.showAll}
                  </button>
                </div>
              )}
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
                    const isSelected = selected.includes(e.entity_id)
                    const unit = String(e.attributes.unit_of_measurement ?? '')
                    return (
                      <button
                        key={e.entity_id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectEntity(e)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                          isSelected ? 'bg-cyan-500/15 text-white' : 'hover:bg-slate-900/80 text-slate-300'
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
              {primary && (
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 flex flex-col gap-3">
                  {combinable && (
                    <div className="flex flex-col gap-2.5">
                      <div>
                        <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.onCard}</span>
                        <div className="flex flex-wrap gap-1.5">
                          {names(selected).map((name, i) => (
                            <button
                              key={selected[i]}
                              type="button"
                              title={selected[i]}
                              aria-label={t.sensor.remove(name)}
                              onClick={() => toggleSensor(selected[i])}
                              className="min-h-8 px-2.5 rounded-lg text-xs font-medium border bg-cyan-500/20 border-cyan-500/40 text-cyan-100 flex items-center gap-1.5 cursor-pointer"
                            >
                              {name}
                              <X className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      </div>
                      {siblings.some((id) => !selected.includes(id)) && (
                        <div>
                          <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.sameDevice}</span>
                          <div className="flex flex-wrap gap-1.5">
                            {names(siblings).map((name, i) => !selected.includes(siblings[i]) && (
                              <button
                                key={siblings[i]}
                                type="button"
                                title={siblings[i]}
                                disabled={selected.length >= MAX_CARD_SENSORS}
                                onClick={() => toggleSensor(siblings[i])}
                                className="min-h-8 px-2.5 rounded-lg text-xs font-medium border border-dashed bg-slate-950 border-slate-600 text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                              >
                                <Plus className="w-3 h-3" />
                                {name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-500">{t.sensor.addHint(MAX_CARD_SENSORS)}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">{t.customTitleLabel}</label>
                      <input
                        type="text"
                        value={customTitle}
                        onChange={(e) => setTypedTitle(e.target.value)}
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
                        <option value="core">{t.cardForm.looks.core}</option>
                        <option value="throttle">{t.styleThrottle}</option>
                        <option value="toggle">{t.styleToggle}</option>
                        <option value="climate">{t.styleClimate}</option>
                        {showcaseStyle && (
                          <optgroup label={t.showcase.group}>
                            <option value={showcaseStyle}>{t.showcase.styles[showcaseStyle]}</option>
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(entityStyle === 'gauge' || entityStyle === 'core' || entityStyle === 'throttle') && (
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
                    {combinable && (
                      <Choice
                        label={t.sensor.graph}
                        value={graph}
                        options={[['none', t.sensor.graphs.none], ['small', t.sensor.graphs.small], ['large', t.sensor.graphs.large]]}
                        onChange={setGraph}
                      />
                    )}
                    {combinable && graph !== 'none' && (
                      <Choice
                        label={t.sensor.period}
                        value={graphHours}
                        options={GRAPH_HOURS.map((hours) => [hours, t.sensor.hours(hours)] as const)}
                        onChange={setGraphHours}
                      />
                    )}
                    {isLightButtonCapable && (
                      <Choice
                        label={t.light.displayMode}
                        value={compactButton ? 'button' : 'card'}
                        options={[
                          ['card', t.light.displayCard],
                          ['button', t.light.displayButton],
                        ]}
                        onChange={(v) => setCompactButton(v === 'button')}
                      />
                    )}
                    {!editing && !(isLightButtonCapable && compactButton) && (
                      <Choice
                        label={t.cardWidthLabel}
                        value={width}
                        options={[['half', t.widthHalf], ['full', t.widthFull]]}
                        onChange={setWidth}
                      />
                    )}
                  </div>

                  {combinable && (
                    <div>
                      <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
                      <SensorCard
                        key={graphHours}
                        card={{ ...input, id: 'preview', type: 'entity' }}
                        states={states}
                        nowMs={previewNow}
                        loadHistory={loadHistory}
                      />
                    </div>
                  )}

                  {(entityStyle === 'throttle' || entityStyle === 'gauge' || entityStyle === 'core') && primary && (() => {
                    const previewEntity = states[primary]
                    const previewUnit = String(previewEntity?.attributes.unit_of_measurement ?? '')
                    const previewVal = parseNumericState(previewEntity)
                    const previewMax = max > 0 ? max : previewUnit === 'W' ? 3000 : previewUnit === 'kW' ? 8 : previewUnit === '°C' ? 40 : previewUnit === '%' ? 100 : 10
                    if (entityStyle !== 'throttle') return (
                      <div>
                        <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
                        <MeterCard
                          core={entityStyle === 'core'}
                          title={customTitle || primary}
                          value={previewVal}
                          displayValue={formatNumberNb(previewVal, previewUnit === 'W' || previewUnit === '%' ? 0 : 1, locale)}
                          unit={previewUnit}
                          max={previewMax}
                          tone="cyan"
                        />
                      </div>
                    )
                    return (
                      <div>
                        <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
                        <PowerThrottleCard
                          title={customTitle || primary}
                          subtitle={primary}
                          value={previewVal}
                          displayValue={formatNumberNb(previewVal, previewUnit === 'W' || previewUnit === '%' ? 0 : 1, locale)}
                          unit={previewUnit}
                          max={previewMax}
                          locale={locale}
                        />
                      </div>
                    )
                  })()}

                  {isLightButtonCapable && compactButton && primary && (
                    <div>
                      <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
                      <div className="rounded-xl bg-slate-950/60 border border-slate-800/80 py-4 flex justify-center">
                        <CompactLightButton
                          card={{ ...input, id: 'preview', type: 'entity' }}
                          title={customTitle || primary}
                          entityId={primary}
                          entity={states[primary]}
                          showcase={showcase}
                          busy={false}
                          preview
                          onCallService={() => {}}
                        />
                      </div>
                    </div>
                  )}

                  {isShowcase(entityStyle) && !(isLightButtonCapable && compactButton) && (
                    <div>
                      <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
                      <div inert className="flex">
                        <LazyShowcase card={{ ...input, id: 'preview', type: 'entity' }} context={showcase} />
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition cursor-pointer"
                    >
                      {editing ? t.sensor.saveCard : t.addToViewBtn}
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
