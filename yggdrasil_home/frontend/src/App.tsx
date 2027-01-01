import { showcaseSummary } from './utils/cardSummary'
import type { ShowcaseContext } from './components/showcase/parts'
import { lockedViews, tabletUrl, renewalDue } from './services/serverSync'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Box,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  ExternalLink,
  Flame,
  Lock,
  LockOpen,
  Gauge,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Palette,
  Pencil,
  Plug,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Thermometer,
  Trash2,
  Wifi,
  WifiOff,
  Archive,
  ScrollText,
  Radio,
  ShieldCheck,
  Workflow,
  Zap,
} from 'lucide-react'
import { cardEntityIds, sensorDecimals, suggestedTitle } from './utils/sensors'
import { AddCardModal } from './components/AddCardModal'
import { AdditionalEntitiesPanel } from './components/AdditionalEntitiesPanel'
import { CutNotice } from './components/CutNotice'
import { cutStatus } from './utils/cutStatus'
import { CardTitle } from './components/CardTitle'
import { LazyClock } from './components/LazyClock'
import { LazyShowcase } from './components/LazyShowcase'
import type { ArcGaugeProps } from './components/ArcGauge'
import { HourUse } from './components/HourUse'
import { MeterCard } from './components/MeterCard'
import { lookOf } from './utils/meterLook'
import { PowerThrottleCard } from './components/PowerThrottleCard'
import { ThemeModal } from './components/ThemeModal'
import { useTheme } from './theme/ThemeContext'
import { CollapsibleCardFrame } from './components/CollapsibleCardFrame'
import { CardGrid } from './components/CardGrid'
import { EntityCard } from './components/EntityCard'
import { isCircle } from './utils/cardGrid'
import { ConnectionModal } from './components/ConnectionModal'
import { lightInfo } from './utils/light'
import { EffektvaktCard } from './components/EffektvaktCard'
import { ElviaCard } from './components/ElviaCard'
import { EnergyFloorplanView } from './components/EnergyFloorplanView'
import { NewViewModal } from './components/NewViewModal'
import { PowerChart } from './components/PowerChart'
import { PowerConsumersView } from './components/PowerConsumersView'
import { WelcomeSetupView } from './components/WelcomeSetupView'

const ActivityLogView = lazy(() => import('./components/ActivityLogView'))
const ArchivePanel = lazy(() => import('./components/ArchivePanel'))
const Heimdall = lazy(() => import('./components/Heimdall'))
const RatatoskView = lazy(() => import('./ratatosk/RatatoskView'))
const VanaheimView = lazy(() => import('./vanaheim/VanaheimView'))
const LoadWizard = lazy(() => import('./components/LoadWizard'))
const PeakGuardPackageModal = lazy(() => import('./components/PeakGuardPackageModal'))
import { NO_LIMIT_SCALE_KW, PowerGoalsContext, powerToneFor } from './config/powerLimit'
import { useDashboardLayout } from './hooks/useDashboardLayout'
import { resetStoredFloorplanPreset, saveFloorplanDirectly } from './hooks/useFloorplan'
import { useHomeAssistant } from './hooks/useHomeAssistant'
import { useLanguage } from './i18n/LanguageContext'
import type { DashboardCardConfig } from './types/layout'
import { buildPowerBreakdown } from './utils/consumers'
import {
  discoverAdditionalPowerEntities,
  formatNumberNb,
  formatTimeWithSeconds,
  bindingValue, parseNumericState,
  secondsSince,
} from './utils/format'
import { buildFloorplanFromHaStructure } from './utils/haFloorplanImport'
import { isNight, visibleTab, type UserModule } from './utils/userAccess'
import { PanelClock, PanelMenu, PanelOffline } from './components/PanelMenu'
import { ViewPinDialog, ViewUnlock } from './components/ViewLock'
import { useOpenedView, usePanel } from './hooks/usePanel'
import { computeRemainingHourBudgetKwh, resolveHybridEnergy } from './utils/hybridEnergy'

const NO_POINTS: never[] = []

export function App() {
  const { lang, setLang, t, locale } = useLanguage()
  const { theme } = useTheme()
  const [historyHours, setHistoryHours] = useState(6)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [themeModalOpen, setThemeModalOpen] = useState(false)
  const [loadOpen, setLoadOpen] = useState<boolean | null>(null)
  const [packageModalOpen, setPackageModalOpen] = useState(false)
  const [addCardOpen, setAddCardOpen] = useState(false)
  const [editingCard, setEditingCard] = useState<DashboardCardConfig | null>(null)
  const [newViewOpen, setNewViewOpen] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [locks, setLocks] = useState<string[]>([])
  const [offlineSince, setOfflineSince] = useState<Date | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)

  const {
    serverInfo,
    config,
    saveConfig,
    bindings,
    updateBindings,
    goals,
    updatePowerLimit,
    snapshotReady,
    status,
    error,
    haVersion,
    states,
    history,
    historyLoading,
    capacitySummary,
    energySnapshot,
    resetEnergyCounters,
    serviceBusy,
    setPrimaryClimateTemp,
    setPrimaryClimateMode,
    togglePeakGuard,
    callEntityService,
    startHaBackup,
    haBackup,
    loadAuditHours,
    fetchHaStructure,
    ratatosk,
    fetchAutomationTraces,
    fetchAutomationTraceDetail,
    liveLogEvents,
    fetchLogbookEvents,
    refreshHistory,
    loadSensorHistory,
    subscribeForecast,
    assetUrl,
  } = useHomeAssistant(historyHours)

  const {
    setupDone,
    views,
    activeTab: savedTab,
    collapsedCards,
    setActiveTab,
    toggleCardCollapsed,
    setAllCardsCollapsed,
    createView,
    deleteView,
    resetOverview,
    applyCleanStart,
    applyAutoSetupFromHa,
    applyDemoSetup,
    reopenSetup,
    addBuiltinCard,
    addEntityCard,
    updateEntityCard,
    updateBuiltinCard,
    removeCard,
    moveCard,
    moveCardTo,
    setCards,
    placeCards,
  } = useDashboardLayout()

  const isInsideHaIngress =
    typeof window !== 'undefined' && window.location.pathname.includes('/api/hassio_ingress/')
  const standaloneDirectUrl = tabletUrl(serverInfo.tablet)

  // 1-sekunds klokketikk
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Fullskjerm-lytter
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // Screen Wake Lock for nettbrett
  useEffect(() => {
    if (!wakeLockActive || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = async () => {
      try {
        sentinel = await navigator.wakeLock.request('screen')
        sentinel.addEventListener('release', () => {
          if (!cancelled) setWakeLockActive(false)
        })
      } catch {
        if (!cancelled) setWakeLockActive(false)
      }
    }
    void acquire()

    return () => {
      cancelled = true
      void sentinel?.release()
    }
  }, [wakeLockActive])

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      // ikke støttet
    }
  }

  // Hovedverdier fra valgte/auto-oppdagede sensorer (+ hybrid W→kWh reserve-integrator)
  const hybridEnergy = useMemo(
    () =>
      resolveHybridEnergy({
        mode: config.mode,
        bindings,
        states,
        snapshot: energySnapshot,
        now,
      }),
    [config.mode, bindings, states, energySnapshot, now]
  )
  const {
    totalPowerW,
    hourlyEnergyKwh,
    dailyEnergyKwh,
    totalEnergyKwh,
    hourlyForecastKwh,
    usingFallbackEngine,
  } = hybridEnergy

  const voltageV = bindings.voltage ? bindingValue(states[bindings.voltage]) : null
  const currentA = bindings.current ? bindingValue(states[bindings.current]) : null
  const cabinetTempC = bindings.cabinetTemp ? bindingValue(states[bindings.cabinetTemp]) : null

  const tvRoomPowerW = bindings.primaryClimatePower
    ? bindingValue(states[bindings.primaryClimatePower])
    : null
  const otherLoadW =
    totalPowerW !== null && tvRoomPowerW !== null ? Math.max(0, totalPowerW - tvRoomPowerW) : null

  const evaAgeSec = bindings.totalPower
    ? secondsSince(states[bindings.totalPower]?.last_updated, now.getTime())
    : null

  const elapsedSec = now.getMinutes() * 60 + now.getSeconds()
  const remSec = 3600 - elapsedSec
  const remMin = Math.floor(remSec / 60)
  const remSecPart = remSec % 60
  const hourProgressPct = (elapsedSec / 3600) * 100

  const remainingBudget = computeRemainingHourBudgetKwh(
    hourlyEnergyKwh,
    goals?.targetKwh ?? null
  )
  const scaleKw = goals?.scaleKw ?? NO_LIMIT_SCALE_KW
  const shortNumber = (value: number) => formatNumberNb(value, Number.isInteger(value) ? 0 : 1, locale)

  const recentPeakPowerW = useMemo(() => {
    const cutoff = now.getTime() - 15 * 60 * 1000
    const pts = bindings.totalPower ? history[bindings.totalPower] ?? [] : []
    let peak = totalPowerW ?? -Infinity
    for (const p of pts) {
      if (p.ts >= cutoff && Number.isFinite(p.value) && p.value > peak) {
        peak = p.value
      }
    }
    return Number.isFinite(peak) && peak > 0 ? peak : null
  }, [history, bindings.totalPower, totalPowerW, now])

  const cut = cutStatus(states, bindings, goals, hourlyForecastKwh, hourlyEnergyKwh)
  const cutNotice = cut && (
    <CutNotice
      status={cut}
      names={cut.ids.map((id) => String(states[id]?.attributes.friendly_name ?? id))}
      cutAt={goals ? formatNumberNb(goals.cutForecastKwh, 1, locale) : ''}
    />
  )

  const powerTone = powerToneFor(totalPowerW, goals)

  const forecastTone =
    hourlyForecastKwh === null || !goals
      ? 'emerald'
      : hourlyForecastKwh > goals.targetKwh
        ? 'rose'
        : hourlyForecastKwh >= goals.cutForecastKwh
          ? 'amber'
          : 'emerald'

  const additionalEntities = useMemo(
    () => discoverAdditionalPowerEntities(states, bindings),
    [states, bindings]
  )
  const powerBreakdown = useMemo(() => buildPowerBreakdown(states, bindings), [states, bindings])

  const hourlyTargetPct =
    hourlyEnergyKwh !== null && goals ? Math.min(100, Math.max(0, (hourlyEnergyKwh / goals.targetKwh) * 100)) : 0
  const isCutActive = bindings.peakGuardToggle ? states[bindings.peakGuardToggle]?.state === 'on' : false

  const canEdit = serverInfo.canEdit !== false
  const shows = (module: UserModule) => !serverInfo.limits?.hiddenModules.includes(module)
  const activeTab = visibleTab(serverInfo.limits, savedTab, views.map((v) => v.id))
  const panel = serverInfo.panel
  const { idle, away, clock, dimmed, wake } = usePanel(panel, now)
  const { reveal, setOpened } = useOpenedView(activeTab, idle)
  const storedView = views.find((v) => v.id === activeTab)
  const activeView = storedView ? reveal(storedView) : null

  // A wall tablet starts in its start view and returns to it when nobody uses it.
  const startView = panel && views.some((v) => v.id === panel.startView) ? panel.startView : ''
  useEffect(() => {
    if (startView) setActiveTab(startView)
  }, [startView, away, setActiveTab])
  const menuIdle = idle >= 20000
  useEffect(() => {
    if (menuIdle) setMenuOpen(false)
  }, [menuIdle])

  const offline = Boolean(panel) && config.mode === 'live' && status !== 'connected'
  useEffect(() => {
    if (!offline) return setOfflineSince(null)
    const since = new Date()
    const timer = setTimeout(() => setOfflineSince(since), 5000)
    return () => clearTimeout(timer)
  }, [offline])

  const canLock = serverInfo.serverMode && canEdit
  useEffect(() => {
    if (canLock) void lockedViews().then(setLocks).catch(() => {})
  }, [canLock])

  const isConsumersTab = activeTab === 'consumers'
  const healthReady = config.mode === 'demo' || (snapshotReady && status === 'connected')
  const isFloorplanTab = activeTab === 'floorplan'
  const isVanaheimTab = activeTab === 'vanaheim'
  const isMimirTab = activeTab === 'mimir'
  const isActivityTab = activeTab === 'activity'
  const backupConnected = config.mode === 'live' && status === 'connected' && snapshotReady
  const isHeimdallTab = activeTab === 'heimdall'
  const isRatatoskTab = activeTab === 'ratatosk'

  const allCollapsedInActiveView = useMemo(() => {
    if (!activeView || activeView.cards.length === 0) return false
    return activeView.cards.every((c) => Boolean(collapsedCards[c.id]))
  }, [activeView, collapsedCards])

  // Hjelper for å få tittel + kompakt oppsummering (for minimert kort)
  const getCardMeta = (
    card: DashboardCardConfig
  ): { title: string; summary?: string; tone: 'cyan' | 'emerald' | 'amber' | 'rose' | 'slate' } => {
    if (card.type === 'entity') {
      const e = card.entityId ? states[card.entityId] : undefined
      const ids = cardEntityIds(card)
      const showcased = showcaseSummary(card, states, t, locale)
      if (showcased !== null) {
        return { title: card.customTitle || suggestedTitle(ids, states, null), summary: showcased, tone: 'cyan' }
      }
      if (ids.length > 1) {
        return {
          title: card.customTitle || suggestedTitle(ids, states, null),
          summary: ids.slice(0, 3).map((id) => {
            const unit = String(states[id]?.attributes.unit_of_measurement ?? '')
            return `${formatNumberNb(parseNumericState(states[id]), sensorDecimals(states[id]?.state ?? '', unit), locale)} ${unit}`.trim()
          }).join(' · '),
          tone: 'cyan',
        }
      }
      const title = card.customTitle || String(e?.attributes.friendly_name ?? card.entityId ?? 'Entitet')
      const unit = String(e?.attributes.unit_of_measurement ?? '')
      const num = parseNumericState(e)
      const brightnessPct = card.entityId?.startsWith('light.') ? lightInfo(e).brightnessPct : null
      const val =
        num !== null
          ? `${formatNumberNb(num, unit === 'W' || unit === '%' ? 0 : 1, locale)} ${unit}`.trim()
          : e?.state === 'on'
            ? [t.on, brightnessPct !== null && `${brightnessPct} %`].filter(Boolean).join(' · ')
            : e?.state === 'off' ? t.off : e?.state ?? t.unavailable
      return { title, summary: val, tone: 'cyan' }
    }

    const cutText = cut?.level === 'active' ? ` · ${t.effektkuttActiveBadge}` : ''
    switch (card.builtinKind) {
      case 'power_gauge':
        return {
          title: t.powerNow,
          summary: `${formatNumberNb(totalPowerW, 0, locale)} W${cutText}`,
          tone: cutText ? 'rose' : powerTone,
        }
      case 'power_throttle':
        return {
          title: t.powerThrottleTitle,
          summary: `${formatNumberNb(totalPowerW, 0, locale)} W${cutText}`,
          tone: cutText ? 'rose' : powerTone,
        }
      case 'forecast_gauge':
        return {
          title: t.hourlyForecast,
          summary: `${formatNumberNb(hourlyForecastKwh, 2, locale)} kWh${cutText}`,
          tone: cutText ? 'rose' : forecastTone,
        }
      case 'kpi_strip':
        return {
          title: t.kpiRowTitle,
          summary: `${formatNumberNb(hourlyEnergyKwh, 2, locale)} kWh · ${formatNumberNb(dailyEnergyKwh, 1, locale)} kWh · ${formatNumberNb(voltageV, 0, locale)} V`,
          tone: 'slate',
        }
      case 'power_chart':
        return {
          title: t.powerHistory,
          summary: `${historyHours}t · ${formatNumberNb(totalPowerW, 0, locale)} W`,
          tone: 'cyan',
        }
      case 'effektvakt':
        return {
          title: t.effektvaktTitle,
          summary: `${isCutActive ? t.cutOn : t.standby} · ${formatNumberNb(tvRoomPowerW, 0, locale)} W`,
          tone: isCutActive ? 'rose' : 'emerald',
        }
      case 'elvia':
        return {
          title: t.elviaTitle,
          summary:
            capacitySummary.averageKw !== null
              ? `${t.tierPrefix} ${capacitySummary.tier} · ${formatNumberNb(capacitySummary.averageKw, 2, locale)} kW`
              : '—',
          tone: (capacitySummary.tier ?? 0) > 2 ? 'rose' : 'emerald',
        }
      case 'additional_entities':
        return {
          title: t.additionalTitle,
          summary: `${additionalEntities.length}`,
          tone: 'slate',
        }
      case 'consumers_mini':
        return {
          title: t.liveFlowTitle,
          summary: `${formatNumberNb(powerBreakdown.measuredSumW, 0, locale)} W (${formatNumberNb(powerBreakdown.coveragePct, 0, locale)}%)`,
          tone: 'amber',
        }
      case 'clock':
        return {
          title: t.clock.title,
          summary: now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
          tone: 'cyan',
        }
      default:
        return { title: 'Kort', tone: 'slate' }
    }
  }

  const showcase: ShowcaseContext = {
    states, nowMs: now.getTime(), serviceBusy, loadHistory: loadSensorHistory, subscribeForecast, assetUrl, onCallService: callEntityService,
  }

  // Render innholdet for hvert kort
  const renderCardContent = (card: DashboardCardConfig) => {
    if (card.type === 'entity') {
      return (
        <EntityCard
          card={card}
          states={states}
          showcase={showcase}
          loadHistory={loadSensorHistory}
          nowMs={now.getTime()}
          serviceBusy={serviceBusy}
          onCallService={callEntityService}
        />
      )
    }

    const hourUse = card.showHourUse && <HourUse kwh={hourlyEnergyKwh} locale={locale} />

    switch (card.builtinKind) {
      case 'power_gauge':
      case 'power_throttle': {
        const look = lookOf(card)
        if (look === 'day' && bindings.totalPower) {
          return (
            <>
              {cutNotice && <div className="mb-2 pr-11">{cutNotice}</div>}
              <LazyShowcase
                card={{ id: card.id, type: 'entity', entityStyle: 'orbit', entityId: bindings.totalPower, width: card.width, customTitle: card.customTitle || t.powerNow }}
                context={{ ...showcase, extra: hourUse }}
              />
            </>
          )
        }
        const limitW = goals?.limitW
        const overLimit = totalPowerW !== null && limitW !== undefined && totalPowerW >= limitW
        const kwText = totalPowerW !== null ? `${formatNumberNb(totalPowerW / 1000, 2, locale)} kW` : null
        const tierLabel = capacitySummary.tier ? `${t.tierPrefix} ${capacitySummary.tier}` : null
        const pillLabel = kwText
          ? overLimit
            ? `${kwText} · ${t.throttleOverLimit}`
            : tierLabel
              ? `${kwText} · ${tierLabel}`
              : kwText
          : undefined
        const diffW = totalPowerW !== null && limitW !== undefined ? Math.round(limitW - totalPowerW) : null

        if (look === 'throttle') return (
          <PowerThrottleCard
            title={card.customTitle || t.powerNow}
            subtitle={t.powerThrottleSub}
            value={totalPowerW}
            displayValue={formatNumberNb(totalPowerW, 0, locale)}
            unit="W"
            min={0}
            max={scaleKw * 1000}
            threshold={limitW}
            thresholdLabel={goals ? `${shortNumber(goals.limitKw)} kW` : undefined}
            peakValue={recentPeakPowerW}
            peakLabel={
              recentPeakPowerW !== null
                ? t.throttleRecentPeak(formatNumberNb(recentPeakPowerW, 0, locale))
                : undefined
            }
            tone={powerTone}
            locale={locale}
            statusPill={
              pillLabel
                ? { label: pillLabel, tone: overLimit ? 'rose' : powerTone }
                : undefined
            }
            footer={
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                {cutNotice && <div className="w-full mb-1">{cutNotice}</div>}
                {hourUse}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                  {tvRoomPowerW !== null && (
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                      <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="text-slate-400">{t.throttleHeaterShort}</span>
                      <strong className="text-slate-100">{formatNumberNb(tvRoomPowerW, 0, locale)} W</strong>
                    </span>
                  )}
                  {otherLoadW !== null && (
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                      <Plug className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="text-slate-400">{t.otherLoad}</span>
                      <strong className="text-slate-100">{formatNumberNb(otherLoadW, 0, locale)} W</strong>
                    </span>
                  )}
                  {(voltageV !== null || currentA !== null) && (
                    <span className="text-slate-200 font-medium">
                      {[
                        voltageV !== null ? `${formatNumberNb(voltageV, 0, locale)} V` : null,
                        currentA !== null ? `${formatNumberNb(currentA, 1, locale)} A` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </div>

                {diffW !== null ? (
                  diffW >= 0 ? (
                    <span className="text-emerald-400 font-medium tabular-nums">
                      {t.throttleHeadroom(formatNumberNb(diffW, 0, locale))}
                    </span>
                  ) : (
                    <span className="text-rose-400 font-semibold tabular-nums">
                      {t.throttleOverBy(formatNumberNb(Math.abs(diffW), 0, locale))}
                    </span>
                  )
                ) : null}
              </div>
            }
          />
        )

        return (
          <MeterCard
            core={look === 'core'}
            title={card.customTitle || t.powerNow}
            subtitle={t.powerNowSub}
            value={totalPowerW}
            displayValue={formatNumberNb(totalPowerW, 0, locale)}
            unit="W"
            min={0}
            max={scaleKw * 1000}
            tone={powerTone}
            markers={goals ? [{ value: goals.limitW, label: `${shortNumber(goals.limitKw)} kW`, color: '#fb7185' }] : []}
            badge={
              totalPowerW !== null && (
                <span className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-800 text-xs font-semibold text-slate-200 tabular-nums">
                  {formatNumberNb(totalPowerW / 1000, 2, locale)} kW
                </span>
              )
            }
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                {cutNotice && <div className="w-full mb-1">{cutNotice}</div>}
                {hourUse}
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-amber-300">
                    <Flame className="w-3.5 h-3.5" />
                    {t.tvRoomHeater}: <strong>{formatNumberNb(tvRoomPowerW, 0, locale)} W</strong>
                  </span>
                  <span className="text-slate-400">
                    {t.otherLoad}: <strong className="text-slate-200">{formatNumberNb(otherLoadW, 0, locale)} W</strong>
                  </span>
                </div>
              </div>
            }
          />
        )
      }

      case 'forecast_gauge': {
        const look = lookOf(card)
        const meter = {
          title: card.customTitle || t.hourlyForecast,
          subtitle: `${t.clockHour} ${String(now.getHours()).padStart(2, '0')}:00–${String((now.getHours() + 1) % 24).padStart(2, '0')}:00`,
          value: hourlyForecastKwh,
          displayValue: formatNumberNb(hourlyForecastKwh, 2, locale),
          unit: 'kWh',
          min: 0,
          max: scaleKw,
          tone: forecastTone as ArcGaugeProps['tone'],
            markers: goals ? [
              { value: goals.resetForecastKwh, label: shortNumber(goals.resetForecastKwh), name: t.cutNotice.levels.reset, color: '#34d399' },
              { value: goals.cutForecastKwh, label: shortNumber(goals.cutForecastKwh), name: t.cutNotice.levels.cut, color: '#fbbf24' },
              { value: goals.targetKwh, label: shortNumber(goals.targetKwh), name: t.cutNotice.levels.target, color: '#fb7185' },
            ] : [],
            badge: (
              hourlyForecastKwh !== null && goals && (
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    hourlyForecastKwh > goals.targetKwh
                      ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                      : hourlyForecastKwh > goals.cutForecastKwh
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                        : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  }`}
                >
                  {hourlyForecastKwh > goals.targetKwh
                    ? t.overTier2
                    : hourlyForecastKwh > goals.cutForecastKwh
                      ? t.cutZone
                      : t.withinTier2}
                </span>
              )
            ),
            footer: (!goals ? <>{cutNotice && <div className="mb-2">{cutNotice}</div>}{hourUse && <div className="mb-2">{hourUse}</div>}<span className="text-slate-400">{t.powerLimit.notChosen}</span></> :
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                {cutNotice && <div className="w-full mb-1">{cutNotice}</div>}
                {hourUse}
                <span className="text-slate-400">{t.remainingBudgetThisHour(shortNumber(goals.targetKwh))}</span>
                <span
                  className={`font-semibold ${
                    remainingBudget.tone === 'rose'
                      ? 'text-rose-400'
                      : remainingBudget.tone === 'amber'
                        ? 'text-amber-300'
                        : remainingBudget.tone === 'emerald'
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                  }`}
                >
                  {remainingBudget.remainingKwh === null
                    ? '—'
                    : remainingBudget.exceeded
                      ? t.passedTarget(shortNumber(goals.targetKwh))
                      : `${formatNumberNb(remainingBudget.remainingKwh, 2, locale)} kWh`}
                </span>
              </div>
            ),
        }
        return look === 'throttle'
          ? <PowerThrottleCard {...meter} threshold={goals?.targetKwh} thresholdLabel={goals ? shortNumber(goals.targetKwh) : undefined} locale={locale} />
          : <MeterCard {...meter} core={look === 'core'} />
      }

      case 'kpi_strip':
        return (
          <div className="glass-card rounded-2xl p-3 sm:p-4 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pr-8">
              <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                {card.customTitle || t.kpiRowTitle}
              </div>
              {usingFallbackEngine && (
                <span
                  title={t.hybridEngineTooltip}
                  className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-cyan-500/15 border border-cyan-500/35 text-cyan-200"
                >
                  {t.hybridEngineBadge}
                </span>
              )}
            </div>
            <div className="grid flex-1 gap-3 grid-cols-[repeat(auto-fit,minmax(min(8.75rem,100%),1fr))]">
              {/* Denne timen */}
              <div hidden={card.hiddenItems?.includes('hour')} className="rounded-xl bg-slate-900/65 border border-slate-800/80 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{t.thisHour}</span>
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {formatNumberNb(hourlyEnergyKwh, 2, locale)}{' '}
                    <span className="text-xs font-medium text-slate-400">kWh</span>
                  </div>
                  {goals && <>
                    <div className="h-1.5 rounded-full bg-slate-950 mt-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          (hourlyEnergyKwh ?? 0) >= goals.cutHourlyKwh ? 'bg-rose-500' : 'bg-cyan-400'
                        }`}
                        style={{ width: `${hourlyTargetPct}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1 tabular-nums">
                      {t.cutAt(shortNumber(goals.cutHourlyKwh), shortNumber(goals.targetKwh))}
                    </div>
                  </>}
                </div>
              </div>

              {/* Forbruk i dag */}
              <div hidden={card.hiddenItems?.includes('today')} className="rounded-xl bg-slate-900/65 border border-slate-800/80 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{t.todayUsage}</span>
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {formatNumberNb(dailyEnergyKwh, 1, locale)}{' '}
                    <span className="text-xs font-medium text-slate-400">kWh</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-2 tabular-nums truncate">
                    {t.totalLabel}: {formatNumberNb(totalEnergyKwh, 1, locale)} kWh
                  </div>
                </div>
              </div>

              {/* Spenning */}
              <div hidden={card.hiddenItems?.includes('voltage')} className="rounded-xl bg-slate-900/65 border border-slate-800/80 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{t.voltage}</span>
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {formatNumberNb(voltageV, 1, locale)}{' '}
                    <span className="text-xs font-medium text-slate-400">V</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-2">
                    {voltageV === null
                      ? '—'
                      : voltageV >= 207 && voltageV <= 253
                        ? t.voltageNormal
                        : t.voltageAbnormal}
                  </div>
                </div>
              </div>

              {/* Strøm */}
              <div hidden={card.hiddenItems?.includes('current')} className="rounded-xl bg-slate-900/65 border border-slate-800/80 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{t.current1Phase}</span>
                  <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {formatNumberNb(currentA, 1, locale)}{' '}
                    <span className="text-xs font-medium text-slate-400">A</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-2 tabular-nums">
                    {currentA !== null && voltageV !== null
                      ? `${t.apparentPower}: ${formatNumberNb((currentA * voltageV) / 1000, 2, locale)} kVA`
                      : 'Eva HAN'}
                  </div>
                </div>
              </div>

              {/* Sikringsskap */}
              <div hidden={card.hiddenItems?.includes('cabinet')} className="rounded-xl bg-slate-900/65 border border-slate-800/80 p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{t.cabinetTemp}</span>
                  <Thermometer className="w-3.5 h-3.5 text-rose-400" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-bold text-white tabular-nums">
                    {formatNumberNb(cabinetTempC, 1, locale)}{' '}
                    <span className="text-xs font-medium text-slate-400">°C</span>
                  </div>
                  <div
                    className={`text-[11px] mt-2 ${
                      cabinetTempC !== null && cabinetTempC > 40
                        ? 'text-rose-400 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {cabinetTempC === null
                      ? '—'
                      : cabinetTempC > 40
                        ? t.cabinetTempHigh
                        : t.cabinetTempNormal}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )

      case 'power_chart':
        return (
          <PowerChart
            totalPoints={history[bindings.totalPower] ?? NO_POINTS}
            tvRoomPoints={history[bindings.primaryClimatePower] ?? NO_POINTS}
            hoursBack={historyHours}
            onChangeHours={setHistoryHours}
            loading={historyLoading}
            onRefresh={refreshHistory}
          />
        )

      case 'effektvakt':
        return (
          <EffektvaktCard
            onLoadPlan={shows('load') ? () => setLoadOpen(true) : undefined}
            effektkuttEntity={bindings.peakGuardToggle ? states[bindings.peakGuardToggle] : undefined}
            savedTempEntity={bindings.savedTempHelper ? states[bindings.savedTempHelper] : undefined}
            tvClimate={bindings.primaryClimate ? states[bindings.primaryClimate] : undefined}
            tvPowerEntity={bindings.primaryClimatePower ? states[bindings.primaryClimatePower] : undefined}
            tvCurrentEntity={bindings.primaryClimateCurrent ? states[bindings.primaryClimateCurrent] : undefined}
            tvVoltageEntity={bindings.primaryClimateVoltage ? states[bindings.primaryClimateVoltage] : undefined}
            hourlyForecastKwh={hourlyForecastKwh}
            hourlyEnergyKwh={hourlyEnergyKwh}
            serviceBusy={serviceBusy}
            onSetTemp={setPrimaryClimateTemp}
            onSetMode={setPrimaryClimateMode}
            onToggleEffektkutt={togglePeakGuard}
            onOpenYamlPackage={panel ? undefined : () => setPackageModalOpen(true)}
          />
        )

      case 'elvia':
        return <ElviaCard key={JSON.stringify([config.mode, bindings.totalEnergyKwh, bindings.totalPower])} summary={capacitySummary} load={loadAuditHours} />

      case 'additional_entities':
        return <AdditionalEntitiesPanel entities={additionalEntities} />

      case 'clock':
        return <LazyClock card={{ ...card, look: lookOf(card) }} context={showcase} powerW={totalPowerW} />

      case 'consumers_mini':
        return (
          <PowerConsumersView
            states={states}
            bindings={bindings}
            hourlyEnergyKwh={hourlyEnergyKwh}
            hourlyForecastKwh={hourlyForecastKwh}
            now={now}
            serviceBusy={serviceBusy}
            onCallService={callEntityService}
          />
        )

      default:
        return null
    }
  }

  const menuHeader = (
    <header className="glass-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-slate-900/90 border border-cyan-400/30 flex items-center justify-center overflow-hidden shadow-inner">
          <img src="./icon.svg" alt="Yggdrasil Home" className="w-9 h-9 object-contain" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">{t.appTitle}</h1>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-violet-500/15 border border-violet-500/35 text-violet-200">
              Alpha 0.1
            </span>
            {serverInfo.serverMode && (
              <span
                title={
                  serverInfo.haosManaged
                    ? 'HAOS Add-on (automatisk tilkobling + sentral synk)'
                    : 'Server-modus (sentral synk til /data)'
                }
                className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-cyan-500/15 border border-cyan-500/35 text-cyan-200"
              >
                {serverInfo.haosManaged ? 'HAOS Add-on' : 'Server Synk'}
              </span>
            )}
            {config.mode === 'demo' ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25 transition cursor-pointer"
              >
                {t.demoMode}
              </button>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                  status === 'connected'
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                }`}
              >
                {status === 'connected' ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {t.liveHa}
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3" />
                    {status === 'connecting' || status === 'authenticating' ? t.connecting : t.disconnected}
                  </>
                )}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 tabular-nums">
            {t.evaSubtitle}
            {evaAgeSec !== null && ` · ${t.updatedAgo(evaAgeSec)}`}
          </p>
        </div>
      </div>

      {/* Klokketime-nedtelling */}
      <div className="hidden xl:flex items-center gap-3 px-3.5 py-2 rounded-xl bg-slate-900/70 border border-slate-800/80 min-w-[235px]">
        <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
        <div className="flex-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200 tabular-nums">{formatTimeWithSeconds(now)}</span>
            <span className="text-slate-400 tabular-nums">
              {String(remMin).padStart(2, '0')}:{String(remSecPart).padStart(2, '0')} {t.remainingInHour}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
            <div
              className="h-full rounded-full bg-cyan-400 transition-all duration-1000"
              style={{ width: `${hourProgressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Verktøyknapper + NO/EN språkvelger */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Tema-velger / Tema-bygger (fungerer også lokalt på veggnettbrett) */}
        <button
          type="button"
          onClick={() => setThemeModalOpen(true)}
          title={t.themeStudio.title}
          className={`px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
            theme.preset !== 'standard'
              ? 'ygg-accent-pill'
              : 'bg-slate-900/80 border-slate-800 text-slate-300 hover:text-white hover:border-slate-600'
          }`}
        >
          <Palette className="w-4 h-4 shrink-0" />
          <span className="hidden md:inline">
            {theme.preset === 'standard' ? t.themeBtn : t.themeStudio.presets[theme.preset].name}
          </span>
        </button>

        {/* NO / EN toggle */}
        <div
          className="flex items-center bg-slate-900/90 border border-slate-800 rounded-xl p-0.5 text-[11px] font-semibold"
          role="group"
          aria-label="Language"
        >
          <button
            type="button"
            onClick={() => setLang('nb')}
            className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
              lang === 'nb'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            NO
          </button>
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
              lang === 'en'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            EN
          </button>
        </div>

        {'wakeLock' in navigator && (
          <button
            type="button"
            onClick={() => setWakeLockActive((v) => !v)}
            title={t.screenWakeTitle}
            className={`p-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              wakeLockActive
                ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Sun className="w-4 h-4" />
            <span className="hidden md:inline">{wakeLockActive ? t.screenOn : t.screen}</span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? t.fullscreenExit : t.fullscreenEnter}
          className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        {!panel && renewalDue(serverInfo.tablet) && (
          <button onClick={() => setSettingsOpen(true)} className="text-xs text-amber-300 underline">
            {serverInfo.tablet?.state === 'expired' ? t.tls.expired : t.tls.renew}
          </button>
        )}
        {isInsideHaIngress && standaloneDirectUrl && (
          <a
            href={standaloneDirectUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={t.openStandaloneTitle}
            className="px-3 py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 hover:bg-cyan-500/25 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.openStandaloneBtn}</span>
          </a>
        )}

        {!panel && (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="px-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700/80 hover:border-cyan-500/50 text-slate-200 hover:text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
        >
          <Settings className="w-4 h-4 text-cyan-400" />
          <span>{t.haSetup}</span>
        </button>
        )}
      </div>
    </header>
  )

  const menuNav = (
    <nav className="glass-card rounded-2xl px-3 py-2.5 flex flex-col gap-2">
      {/* Rad 1: Systemmoduler (Energikart, Strømbrukere, Smart laststyring, Vanaheim, Heimdall, Mímir, Hugin) */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1.5 select-none">
          {t.navModulesLabel}
        </span>

        {/* 2D/3D Energikart */}
        {shows('floorplan') && (
          <button
            type="button"
            onClick={() => {
              setEditMode(false)
              setActiveTab('floorplan')
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isFloorplanTab
                ? 'bg-gradient-to-r from-cyan-500/25 via-blue-500/25 to-violet-500/25 border-cyan-400/55 text-white shadow-[0_0_20px_-6px_rgba(34,211,238,0.6)]'
                : 'bg-gradient-to-r from-cyan-500/10 to-violet-500/10 border-cyan-500/30 text-cyan-200 hover:border-cyan-400/60 hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-cyan-400" />
            <span>{t.navFloorplan}</span>
          </button>
        )}

        {/* Strømbrukere */}
        {shows('consumers') && (
          <button
            type="button"
            onClick={() => {
              setEditMode(false)
              setActiveTab('consumers')
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isConsumersTab
                ? 'bg-gradient-to-r from-amber-500/25 via-cyan-500/25 to-violet-500/25 border-amber-400/50 text-white shadow-[0_0_20px_-6px_rgba(245,158,11,0.55)]'
                : 'bg-gradient-to-r from-amber-500/10 to-cyan-500/10 border-amber-500/30 text-amber-200 hover:border-amber-400/60 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>{t.navConsumers}</span>
            {powerBreakdown.activeCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-md bg-amber-500/20 text-amber-300 text-[10px] tabular-nums">
                {powerBreakdown.activeCount}
              </span>
            )}
          </button>
        )}

        {/* Smart laststyring */}
        {shows('load') && (
          <button
            type="button"
            onClick={() => setLoadOpen(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border border-amber-500/35 bg-gradient-to-r from-amber-500/10 to-orange-500/10 text-amber-200 hover:border-amber-400/60 hover:text-white transition cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>{t.loadControl.title}</span>
          </button>
        )}

        {/* Vanaheim (Blueprint-automasjon) */}
        {shows('vanaheim') && (
          <button
            type="button"
            title={t.vanaheimSubtitle}
            onClick={() => {
              setEditMode(false)
              setActiveTab('vanaheim')
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isVanaheimTab
                ? 'bg-gradient-to-r from-violet-500/30 via-fuchsia-500/25 to-cyan-500/25 border-violet-400/60 text-white shadow-[0_0_20px_-6px_rgba(139,92,246,0.65)]'
                : 'bg-gradient-to-r from-violet-500/10 to-cyan-500/10 border-violet-500/35 text-violet-200 hover:border-violet-400/60 hover:text-white'
            }`}
          >
            <Workflow className="w-3.5 h-3.5 text-violet-400" />
            <span>{t.navVanaheim}</span>
          </button>
        )}

        {/* Heimdall (Systemhelse) */}
        {shows('heimdall') && (
          <button
            type="button"
            aria-pressed={isHeimdallTab}
            title={t.heimdall.title}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isHeimdallTab
                ? 'bg-gradient-to-r from-teal-500/30 via-emerald-500/20 to-cyan-500/25 border-teal-400/60 text-white shadow-[0_0_20px_-6px_rgba(45,212,191,0.6)]'
                : 'bg-gradient-to-r from-teal-500/10 to-cyan-500/10 border-teal-500/35 text-teal-200 hover:border-teal-400/60 hover:text-white'
            }`}
            onClick={() => { setEditMode(false); setActiveTab('heimdall') }}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-teal-300" />
            <span>{t.heimdall.tab}</span>
          </button>
        )}

        {/* Ratatosk · Enheter og Zigbee-nett (ikke på sammenkoblede nettbrett) */}
        {canEdit && (
          <button
              type="button"
              aria-pressed={isRatatoskTab}
              title={t.ratatosk.title}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
                isRatatoskTab
                  ? 'bg-gradient-to-r from-lime-500/30 via-green-500/20 to-emerald-500/25 border-lime-400/60 text-white shadow-[0_0_20px_-6px_rgba(163,230,53,0.6)]'
                  : 'bg-gradient-to-r from-lime-500/10 to-emerald-500/10 border-lime-500/35 text-lime-200 hover:border-lime-400/60 hover:text-white'
              }`}
              onClick={() => { setEditMode(false); setActiveTab('ratatosk') }}
            >
              <Radio className="w-3.5 h-3.5 text-lime-300" />
              <span>{t.ratatosk.tab}</span>
            </button>
        )}

        {/* Hugin · Logg (Aktivitetslogg) */}
        {shows('activity') && (
          <button
            type="button"
            aria-pressed={isActivityTab}
            title={t.activityLog.title}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isActivityTab
                ? 'bg-gradient-to-r from-emerald-500/30 via-green-500/20 to-teal-500/25 border-emerald-400/60 text-white shadow-[0_0_20px_-6px_rgba(52,211,153,0.6)]'
                : 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 border-emerald-500/35 text-emerald-200 hover:border-emerald-400/60 hover:text-white'
            }`}
            onClick={() => { setEditMode(false); setActiveTab('activity') }}
          >
            <ScrollText className="w-3.5 h-3.5 text-emerald-300" />
            <span>{t.activityLog.tab}</span>
          </button>
        )}

        {/* Mímir · Backup (Ingress-beskyttet) */}
        {serverInfo.canReset && (
          <button
            type="button"
            aria-pressed={isMimirTab}
            title={t.archive.title}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
              isMimirTab
                ? 'bg-gradient-to-r from-sky-500/30 via-blue-500/20 to-indigo-500/25 border-sky-400/60 text-white shadow-[0_0_20px_-6px_rgba(56,189,248,0.6)]'
                : 'bg-gradient-to-r from-sky-500/10 to-indigo-500/10 border-sky-500/35 text-sky-200 hover:border-sky-400/60 hover:text-white'
            }`}
            onClick={() => { setEditMode(false); setActiveTab('mimir') }}
          >
            <Archive className="w-3.5 h-3.5 text-sky-300" />
            <span>{t.archive.tab}</span>
          </button>
        )}
      </div>

      {/* Rad 2: Brukerens visninger + kontroller for aktiv visning */}
      <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1.5 select-none">
            {t.navViewsLabel}
          </span>

          {/* Oversikt og brukerens egne visninger */}
          {views.map((view) => {
            const active = activeTab === view.id
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => {
                  setActiveTab(view.id)
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-100'
                    : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                }`}
              >
                {view.locked || locks.includes(view.id) ? <Lock className="w-3.5 h-3.5" /> : <LayoutDashboard className="w-3.5 h-3.5" />}
                <span>{view.isDefaultOverview ? t.navOverview : view.name}</span>
              </button>
            )
          })}

          {/* + Ny visning */}
          {canEdit && (
            <button
              type="button"
              onClick={() => setNewViewOpen(true)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900/50 border border-dashed border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-500/50 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.newView}</span>
            </button>
          )}
        </div>

        {/* Høyre kontroller for aktiv kortvisning */}
        {activeView && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {activeView.cards.length > 0 && (
              <button
                type="button"
                onClick={() => setAllCardsCollapsed(activeView.id, !allCollapsedInActiveView)}
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900/80 border border-slate-800 hover:border-slate-600 text-slate-300 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
              >
                {allCollapsedInActiveView ? (
                  <>
                    <ChevronsUpDown className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{t.expandAll}</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="w-3.5 h-3.5 text-slate-400" />
                    <span>{t.collapseAll}</span>
                  </>
                )}
              </button>
            )}

            {canEdit && (
              <>
                <button
                type="button"
                onClick={() => setAddCardOpen(true)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 border border-cyan-500/35 hover:bg-cyan-500/25 text-cyan-200 flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.addCard}</span>
              </button>

              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                  editMode
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                    : 'bg-slate-900/80 border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{editMode ? t.doneCustomizing : t.customizeView}</span>
              </button>
              </>
            )}

            {canLock && (
              <button
                type="button"
                onClick={() => setPinOpen(true)}
                title={t.viewLock.title}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border bg-slate-900/80 border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
              >
                {locks.includes(activeView.id) ? <Lock className="w-3.5 h-3.5 text-cyan-400" /> : <LockOpen className="w-3.5 h-3.5" />}
                <span>{t.viewLock.button}</span>
              </button>
            )}

            {editMode && activeView.isDefaultOverview && (
              <button
                type="button"
                onClick={resetOverview}
                title={t.resetOverview}
                className="px-2.5 py-1.5 rounded-xl text-xs bg-slate-900 border border-slate-700 text-slate-300 hover:text-white flex items-center gap-1 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            {editMode && !activeView.isDefaultOverview && (
              <button
                type="button"
                onClick={() => {
                  deleteView(activeView.id)
                  setEditMode(false)
                }}
                title={t.deleteView}
                className="px-2.5 py-1.5 rounded-xl text-xs bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25 flex items-center gap-1 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.deleteView}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </nav>
  )

  return (
    <PowerGoalsContext.Provider value={goals}>
    <div className="min-h-screen bg-[#080c14] text-slate-100 safe-area-pad">
      {/* Bakgrunnsglød */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden -z-10">
        <div className="absolute -top-40 left-1/4 w-[520px] h-[520px] rounded-full bg-cyan-500/[0.06] blur-[120px]" />
        <div className="absolute top-1/3 -right-32 w-[460px] h-[460px] rounded-full bg-emerald-500/[0.05] blur-[120px]" />
      </div>

      <div className="max-w-[1440px] mx-auto flex flex-col gap-3.5">
        {/* Toppfelt */}
        {panel ? (
          <PanelMenu
            title={activeView ? (activeView.isDefaultOverview ? t.navOverview : activeView.name) : t.panel.openMenu}
            open={menuOpen}
            onOpen={setMenuOpen}
          >
            {menuHeader}
            {setupDone && <div onClick={(event) => { if ((event.target as Element).closest('button')) setMenuOpen(false) }}>{menuNav}</div>}
          </PanelMenu>
        ) : menuHeader}

        {/* Første oppstart: Ren veiviser (Start rent / Smart auto-oppsett / Demo) */}
        {!setupDone ? (
          <WelcomeSetupView
            states={states}
            bindings={bindings}
            connectionMode={config.mode}
            haConnected={status === 'connected'}
            onStartClean={() => {
              resetStoredFloorplanPreset('blank')
              applyCleanStart()
            }}
            onStartAutoFromHa={async (alsoImportHaRooms) => {
              if (alsoImportHaRooms) {
                const structure = await fetchHaStructure()
                if (structure && structure.areas.length > 0) {
                  saveFloorplanDirectly(
                    buildFloorplanFromHaStructure(structure, states, bindings.totalPower)
                  )
                } else {
                  resetStoredFloorplanPreset('blank')
                }
              } else {
                resetStoredFloorplanPreset('blank')
              }
              applyAutoSetupFromHa(states, bindings)
            }}
            onStartDemo={() => {
              saveConfig({ ...config, mode: 'demo' })
              resetStoredFloorplanPreset('demo')
              applyDemoSetup()
            }}
            onOpenHaSettings={() => setSettingsOpen(true)}
          />
        ) : (
        <>
        {/* 2-rads navigasjon: Systemmoduler øverst, brukerens visninger nederst */}
        {!panel && menuNav}

        {/* Demo / Feilbanner */}
        {config.mode === 'demo' && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-200">
              <Wifi className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{t.demoBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold transition cursor-pointer"
            >
              {t.connectHa}
            </button>
          </div>
        )}

        {config.mode === 'live' && error && !panel && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/40 text-white font-semibold transition cursor-pointer"
            >
              {t.editSettings}
            </button>
          </div>
        )}

        {/* Visning 1: Fancy Strømbrukere */}
        {isConsumersTab && (
          <PowerConsumersView
            states={states}
            bindings={bindings}
            hourlyEnergyKwh={hourlyEnergyKwh}
            hourlyForecastKwh={hourlyForecastKwh}
            now={now}
            serviceBusy={serviceBusy}
            onCallService={callEntityService}
          />
        )}

        {isActivityTab && (
          <Suspense
            fallback={
              <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.activityLog.loading}
              </div>
            }
          >
            <ActivityLogView
              states={states}
              liveEvents={liveLogEvents}
              fetchLogbook={fetchLogbookEvents}
              fetchAutomationTraces={fetchAutomationTraces}
              fetchAutomationTraceDetail={fetchAutomationTraceDetail}
              demo={config.mode === 'demo'}
              connected={healthReady}
            />
          </Suspense>
        )}

        {serverInfo.canReset && isMimirTab && (
          <Suspense
            fallback={
              <div role="status" className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.archive.title}…
              </div>
            }
          >
            <ArchivePanel
              states={backupConnected ? states : {}}
              start={backupConnected && serverInfo.canPair && !config.token.trim() ? startHaBackup : undefined}
              haBackup={haBackup}
            />
          </Suspense>
        )}

        {isHeimdallTab && (
          <Suspense
            fallback={
              <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.heimdall.busy}
              </div>
            }
          >
            {healthReady ? (
              <Heimdall
                key={config.mode}
                states={states}
                bindings={bindings}
                views={views}
                demo={config.mode === 'demo'}
                minute={Math.floor(now.getTime() / 60000)}
                traces={fetchAutomationTraces}
                openHouse={() => setActiveTab('floorplan')}
              />
            ) : (
              <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.heimdall.waiting}
              </div>
            )}
          </Suspense>
        )}

        {isRatatoskTab && (
          <Suspense
            fallback={
              <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.ratatosk.waiting}
              </div>
            }
          >
            <RatatoskView
              key={config.mode}
              api={ratatosk}
              states={states}
              connecting={config.mode === 'live' && status !== 'connected' && status !== 'error'}
            />
          </Suspense>
        )}

        {/* Visning 2: 2D / 3D Energikart */}
        {isFloorplanTab && (
          <EnergyFloorplanView
            healthReady={healthReady}
            minute={Math.floor(now.getTime() / 60000)}
            states={states}
            mainPowerEntityId={bindings.totalPower}
            canImportFromHa={config.mode === 'live' && status === 'connected'}
            onFetchHaStructure={fetchHaStructure}
            serviceBusy={serviceBusy}
            onCallService={callEntityService}
          />
        )}

        {/* Visning 3: Vanaheim (Blueprint-automasjon) */}
        {isVanaheimTab && (
          <Suspense
            fallback={
              <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
                {t.vanaheimLoading}
              </div>
            }
          >
            <VanaheimView
              states={states}
              haConnected={config.mode === 'live' && status === 'connected'}
              canDeploy={Boolean(serverInfo.canDeploy)}
              onCallService={callEntityService}
              fetchAutomationTraces={fetchAutomationTraces}
              fetchAutomationTraceDetail={fetchAutomationTraceDetail}
            />
          </Suspense>
        )}

        {/* Visning 2: Oversikt eller egendefinert visning */}
        {activeView?.locked && (
          <ViewUnlock
            key={activeView.id}
            id={activeView.id}
            name={activeView.isDefaultOverview ? t.navOverview : activeView.name}
            onOpened={(cards) => setOpened({ id: activeView.id, cards })}
          />
        )}
        {activeView && !activeView.locked && (
          <>
            {activeView.cards.length === 0 ? (
              <div className="glass-card rounded-2xl p-10 text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center">
                  <LayoutDashboard className="w-6 h-6" />
                </div>
                <h2 className="text-base font-semibold text-white">{t.emptyCustomViewTitle}</h2>
                <p className="text-xs text-slate-400 max-w-md">{t.emptyCustomViewDesc}</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setAddCardOpen(true)}
                    className="mt-1 px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {t.addCard}
                  </button>
                )}
              </div>
            ) : (
              <CardGrid
                key={activeView.id}
                cards={activeView.cards}
                editMode={editMode && canEdit}
                titleOf={(card) => card.customTitle || getCardMeta(card).title}
                onPlace={(places) => placeCards(activeView.id, places)}
                onMoveNextTo={(id, targetId, before) => moveCardTo(activeView.id, id, targetId, before)}
                onRestore={(cards) => setCards(activeView.id, cards)}
                onEdit={setEditingCard}
                onRemove={(card) => removeCard(activeView.id, card.id)}
                renderCard={(card, slot, idx) => {
                  const usual = getCardMeta(card)
                  const meta = { ...usual, title: card.customTitle || usual.title }
                  return (
                    <CollapsibleCardFrame
                      key={card.id}
                      id={card.id}
                      slot={slot}
                      bare={isCircle(card)}
                      title={meta.title}
                      summaryValue={meta.summary}
                      summaryTone={meta.tone}
                      collapsed={Boolean(collapsedCards[card.id])}
                      onToggleCollapse={() => toggleCardCollapsed(card.id)}
                      canMoveUp={idx > 0}
                      canMoveDown={idx < activeView.cards.length - 1}
                      onMoveUp={() => moveCard(activeView.id, card.id, -1)}
                      onMoveDown={() => moveCard(activeView.id, card.id, 1)}
                      onRemove={() => removeCard(activeView.id, card.id)}
                      onEdit={() => setEditingCard(card)}
                    >
                      <CardTitle value={card.customTitle}>{renderCardContent(card)}</CardTitle>
                    </CollapsibleCardFrame>
                  )
                }}
              />
            )}
          </>
        )}
        </>
        )}
      </div>

      {offlineSince && <PanelOffline since={offlineSince} />}
      {dimmed && !clock && <div aria-hidden className="fixed inset-0 z-[800] bg-black/60 pointer-events-none" />}
      {clock && panel && <PanelClock now={now} night={isNight(panel.nightFrom, panel.nightTo, now)} onWake={wake} />}

      {/* Modaler */}
      {pinOpen && canLock && activeView && (
        <ViewPinDialog
          id={activeView.id}
          name={activeView.isDefaultOverview ? t.navOverview : activeView.name}
          locked={locks.includes(activeView.id)}
          onClose={() => setPinOpen(false)}
          onSaved={(locked) => setLocks((ids) => [...ids.filter((id) => id !== activeView.id), ...(locked ? [activeView.id] : [])])}
        />
      )}
      <ConnectionModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={config}
        bindings={bindings}
        onSave={saveConfig}
        canPair={serverInfo.canPair}
        canReset={serverInfo.canReset}
        onOpenMimir={() => { setSettingsOpen(false); setEditMode(false); setActiveTab('mimir') }}
        views={views}
        tablet={serverInfo.tablet}
        onUpdateBindings={updateBindings}
        limitKw={goals?.limitKw ?? null}
        onUpdateLimit={canEdit ? updatePowerLimit : undefined}
        onReopenSetup={reopenSetup}
        status={status}
        error={error}
        haVersion={haVersion}
        states={states}
        energySnapshot={energySnapshot}
        usingFallbackEnergy={usingFallbackEngine}
        onResetEnergy={resetEnergyCounters}
        onOpenYamlPackage={() => setPackageModalOpen(true)}
      />

      {loadOpen !== null && (
        <Suspense fallback={null}>
          <LoadWizard key={JSON.stringify([config.mode, bindings.totalPower, bindings.hourlyEnergyKwh])}
            open={loadOpen} close={() => setLoadOpen(false)} states={states} now={now}
            bindings={bindings} demo={config.mode === 'demo'} connected={healthReady} load={loadAuditHours}/>
        </Suspense>
      )}

      {packageModalOpen && (
        <Suspense fallback={null}>
          <PeakGuardPackageModal
            open={packageModalOpen}
            onClose={() => setPackageModalOpen(false)}
            bindings={bindings}
            states={states}
          />
        </Suspense>
      )}

      {activeView && (addCardOpen || editingCard) && (
        <AddCardModal
          editing={editingCard}
          onClose={() => {
            setAddCardOpen(false)
            setEditingCard(null)
          }}
          fetchHaStructure={fetchHaStructure}
          loadHistory={loadSensorHistory}
          showcase={showcase}
          states={states}
          existingCards={activeView.cards}
          previewBuiltin={(card) => <CardTitle value={card.customTitle}>{renderCardContent(card)}</CardTitle>}
          hasPowerSensor={Boolean(bindings.totalPower)}
          onSaveBuiltin={(input) =>
            editingCard ? updateBuiltinCard(activeView.id, editingCard.id, input) : addBuiltinCard(activeView.id, input)
          }
          onSaveEntity={(input) =>
            editingCard
              ? updateEntityCard(activeView.id, editingCard.id, input)
              : addEntityCard(activeView.id, input)
          }
        />
      )}

      <NewViewModal
        open={newViewOpen}
        onClose={() => setNewViewOpen(false)}
        onCreate={(name, template) => {
          createView(name, template)
          setEditMode(true)
        }}
      />

      <ThemeModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} />
    </div>
    </PowerGoalsContext.Provider>
  )
}

export default App
