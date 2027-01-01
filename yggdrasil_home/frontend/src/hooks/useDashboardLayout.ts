import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntityBindings } from '../config/haEntities'
import { shared, saveShared } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'
import type {
  ActiveTabId,
  BuiltinCardInput,
  DashboardCardConfig,
  DashboardViewConfig,
  EntityCardInput,
} from '../types/layout'

import { moveNextTo } from '../utils/cardDrag'
import { keepPlace, withPlaces, type Places } from '../utils/cardGrid'

const LAYOUT_STORAGE_KEY = 'yggdrasil_layout_v1'

export function createDefaultOverviewCards(): DashboardCardConfig[] {
  return [
    { id: 'builtin-power-gauge', type: 'builtin', builtinKind: 'power_gauge', width: 'half' },
    { id: 'builtin-forecast-gauge', type: 'builtin', builtinKind: 'forecast_gauge', width: 'half' },
    { id: 'builtin-kpi-strip', type: 'builtin', builtinKind: 'kpi_strip', width: 'full' },
    { id: 'builtin-power-chart', type: 'builtin', builtinKind: 'power_chart', width: 'half' },
    { id: 'builtin-effektvakt', type: 'builtin', builtinKind: 'effektvakt', width: 'half' },
    { id: 'builtin-elvia', type: 'builtin', builtinKind: 'elvia', width: 'half' },
    { id: 'builtin-additional', type: 'builtin', builtinKind: 'additional_entities', width: 'half' },
    {
      id: 'demo-indoor-climate', type: 'entity', entityStyle: 'stat', width: 'half',
      entityId: 'sensor.demo_climate_temperature',
      extraEntityIds: ['sensor.demo_climate_humidity', 'sensor.demo_climate_pressure'],
    },
    {
      id: 'demo-room', type: 'entity', entityStyle: 'room', width: 'full', customTitle: 'Living Room',
      entityId: 'light.demo_living_room',
      extraEntityIds: ['light.demo_hallway', 'climate.demo_bedroom_heater', 'cover.demo_blinds', 'cover.demo_garage', 'fan.demo_ceiling',
        'media_player.demo_speaker', 'sensor.demo_climate_temperature', 'sensor.demo_climate_humidity'],
    },
    { id: 'demo-sky', type: 'entity', entityStyle: 'sky', entityId: 'weather.demo_home', width: 'half' },
    { id: 'demo-aura', type: 'entity', entityStyle: 'aura', entityId: 'light.demo_living_room', width: 'half' },
  ]
}

interface StoredLayout {
  setupDone: boolean
  views: DashboardViewConfig[]
  collapsedCards: Record<string, boolean>
  activeTab: ActiveTabId
}

function createInitialLayout(): StoredLayout {
  return {
    setupDone: false,
    views: [
      {
        id: 'overview',
        name: 'Oversikt',
        isDefaultOverview: true,
        cards: [],
      },
    ],
    collapsedCards: {},
    activeTab: 'overview',
  }
}

function buildAutoDetectedCards(
  states: Record<string, HAEntityState>,
  bindings: EntityBindings
): DashboardCardConfig[] {
  const cards: DashboardCardConfig[] = []
  const has = (id: string) => Boolean(id && states[id])

  if (has(bindings.totalPower)) {
    cards.push({ id: 'builtin-power-gauge', type: 'builtin', builtinKind: 'power_gauge', width: 'half' })
  }
  if (has(bindings.hourlyForecastKwh)) {
    cards.push({ id: 'builtin-forecast-gauge', type: 'builtin', builtinKind: 'forecast_gauge', width: 'half' })
  }
  if (has(bindings.hourlyEnergyKwh) || has(bindings.voltage) || has(bindings.current)) {
    cards.push({ id: 'builtin-kpi-strip', type: 'builtin', builtinKind: 'kpi_strip', width: 'full' })
  }
  if (has(bindings.totalPower)) {
    cards.push({ id: 'builtin-power-chart', type: 'builtin', builtinKind: 'power_chart', width: 'half' })
  }
  if (has(bindings.peakGuardToggle) || has(bindings.primaryClimate)) {
    cards.push({ id: 'builtin-effektvakt', type: 'builtin', builtinKind: 'effektvakt', width: 'half' })
  }
  if (has(bindings.totalEnergyKwh)) {
    cards.push({ id: 'builtin-elvia', type: 'builtin', builtinKind: 'elvia', width: 'half' })
  }

  // Hvis brukeren IKKE har Eva-måler, lag smarte kort for reelle entiteter funnet i deres HA
  if (cards.length === 0) {
    const all = Object.values(states)
    const climates = all.filter((e) => e.entity_id.startsWith('climate.')).slice(0, 2)
    const powers = all
      .filter(
        (e) =>
          e.entity_id.startsWith('sensor.') &&
          (e.attributes.unit_of_measurement === 'W' || e.attributes.device_class === 'power')
      )
      .slice(0, 2)
    const toggles = all
      .filter((e) => e.entity_id.startsWith('light.') || e.entity_id.startsWith('switch.'))
      .slice(0, 2)

    for (const c of climates) {
      cards.push({
        id: `auto-${c.entity_id}`,
        type: 'entity',
        entityId: c.entity_id,
        entityStyle: 'climate',
        width: 'half',
      })
    }
    for (const p of powers) {
      cards.push({
        id: `auto-${p.entity_id}`,
        type: 'entity',
        entityId: p.entity_id,
        entityStyle: 'stat',
        width: 'half',
      })
    }
    for (const sw of toggles) {
      cards.push({
        id: `auto-${sw.entity_id}`,
        type: 'entity',
        entityId: sw.entity_id,
        entityStyle: 'toggle',
        width: 'half',
      })
    }
  } else {
    cards.push({ id: 'builtin-additional', type: 'builtin', builtinKind: 'additional_entities', width: 'half' })
  }

  return cards
}

function loadLayout(): StoredLayout {
  try {
    const parsed = (shared.layout ?? JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? '{}')) as Partial<StoredLayout>
    if (!Array.isArray(parsed.views) || parsed.views.length === 0) {
      return createInitialLayout()
    }
    return {
      setupDone: Boolean(parsed.setupDone),
      views: parsed.views,
      collapsedCards: parsed.collapsedCards ?? {},
      activeTab: parsed.activeTab ?? 'overview',
    }
  } catch {
    return createInitialLayout()
  }
}

export type NewViewTemplate = 'blank' | 'minimal' | 'energy'

export function useDashboardLayout() {
  const [layout, setLayout] = useState<StoredLayout>(loadLayout)
  const previous = useRef(layout)

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout))
    } catch {
      // ignore storage errors
    }

    const last = previous.current
    previous.current = layout
    // Navigating between tabs alone must not invalidate another device's layout.
    if (last.views === layout.views && last.collapsedCards === layout.collapsedCards &&
        last.setupDone === layout.setupDone) return
    saveShared('layout', layout, 600)
  }, [layout])

  const setActiveTab = useCallback((tabId: ActiveTabId) => {
    setLayout((prev) => ({ ...prev, activeTab: tabId }))
  }, [])

  const toggleCardCollapsed = useCallback((cardId: string) => {
    setLayout((prev) => ({
      ...prev,
      collapsedCards: {
        ...prev.collapsedCards,
        [cardId]: !prev.collapsedCards[cardId],
      },
    }))
  }, [])

  const setAllCardsCollapsed = useCallback((viewId: string, collapsed: boolean) => {
    setLayout((prev) => {
      const view = prev.views.find((v) => v.id === viewId)
      if (!view) return prev
      const nextMap = { ...prev.collapsedCards }
      for (const c of view.cards) {
        nextMap[c.id] = collapsed
      }
      return { ...prev, collapsedCards: nextMap }
    })
  }, [])

  const createView = useCallback((name: string, template: NewViewTemplate) => {
    const id = `view-${Date.now().toString(36)}`
    let cards: DashboardCardConfig[] = []
    if (template === 'minimal') {
      cards = [
        { id: `${id}-power`, type: 'builtin', builtinKind: 'power_gauge', width: 'half' },
        { id: `${id}-forecast`, type: 'builtin', builtinKind: 'forecast_gauge', width: 'half' },
        { id: `${id}-effektvakt`, type: 'builtin', builtinKind: 'effektvakt', width: 'full' },
      ]
    } else if (template === 'energy') {
      cards = [
        { id: `${id}-forecast`, type: 'builtin', builtinKind: 'forecast_gauge', width: 'half' },
        { id: `${id}-elvia`, type: 'builtin', builtinKind: 'elvia', width: 'half' },
        { id: `${id}-chart`, type: 'builtin', builtinKind: 'power_chart', width: 'full' },
      ]
    }

    const nextView: DashboardViewConfig = {
      id,
      name: name.trim() || 'Min visning',
      cards,
    }

    setLayout((prev) => ({
      ...prev,
      views: [...prev.views, nextView],
      activeTab: id,
    }))
    return id
  }, [])

  const deleteView = useCallback((viewId: string) => {
    setLayout((prev) => {
      const target = prev.views.find((v) => v.id === viewId)
      if (!target || target.isDefaultOverview) return prev
      const nextViews = prev.views.filter((v) => v.id !== viewId)
      return {
        ...prev,
        views: nextViews,
        activeTab: prev.activeTab === viewId ? 'overview' : prev.activeTab,
      }
    })
  }, [])

  const resetOverview = useCallback(() => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) =>
        v.isDefaultOverview ? { ...v, cards: [] } : v
      ),
      collapsedCards: {},
    }))
  }, [])

  const applyCleanStart = useCallback(() => {
    setLayout({
      setupDone: true,
      views: [{ id: 'overview', name: 'Oversikt', isDefaultOverview: true, cards: [] }],
      collapsedCards: {},
      activeTab: 'overview',
    })
  }, [])

  const applyAutoSetupFromHa = useCallback(
    (states: Record<string, HAEntityState>, bindings: EntityBindings) => {
      const detected = buildAutoDetectedCards(states, bindings)
      setLayout({
        setupDone: true,
        views: [{ id: 'overview', name: 'Oversikt', isDefaultOverview: true, cards: detected }],
        collapsedCards: {},
        activeTab: 'overview',
      })
    },
    []
  )

  const applyDemoSetup = useCallback(() => {
    setLayout({
      setupDone: true,
      views: [
        {
          id: 'overview',
          name: 'Oversikt',
          isDefaultOverview: true,
          cards: createDefaultOverviewCards(),
        },
      ],
      collapsedCards: {},
      activeTab: 'overview',
    })
  }, [])

  const reopenSetup = useCallback(() => {
    setLayout((prev) => ({ ...prev, setupDone: false }))
  }, [])

  const addBuiltinCard = useCallback((viewId: string, input: BuiltinCardInput) => {
    const card: DashboardCardConfig = {
      ...input,
      id: `card-${input.builtinKind}-${Date.now().toString(36)}`,
      type: 'builtin',
    }
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, cards: [...v.cards, card] } : v)),
    }))
  }, [])

  const addEntityCard = useCallback((viewId: string, input: EntityCardInput) => {
    const card: DashboardCardConfig = {
      ...input,
      id: `entity-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      type: 'entity',
    }
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, cards: [...v.cards, card] } : v)),
    }))
  }, [])

  const updateEntityCard = useCallback((viewId: string, cardId: string, input: EntityCardInput) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) =>
        v.id === viewId
          ? { ...v, cards: v.cards.map((c) => (c.id === cardId ? keepPlace(c, { ...input, id: c.id, type: 'entity' }) : c)) }
          : v
      ),
    }))
  }, [])

  const updateBuiltinCard = useCallback((viewId: string, cardId: string, input: BuiltinCardInput) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) =>
        v.id === viewId
          ? { ...v, cards: v.cards.map((c) => (c.id === cardId ? keepPlace(c, { ...input, id: c.id, type: 'builtin' }) : c)) }
          : v
      ),
    }))
  }, [])

  const removeCard = useCallback((viewId: string, cardId: string) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) =>
        v.id === viewId ? { ...v, cards: v.cards.filter((c) => c.id !== cardId) } : v
      ),
    }))
  }, [])

  const moveCard = useCallback((viewId: string, cardId: string, dir: -1 | 1) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) => {
        if (v.id !== viewId) return v
        const idx = v.cards.findIndex((c) => c.id === cardId)
        if (idx === -1) return v
        const target = idx + dir
        if (target < 0 || target >= v.cards.length) return v
        const copy = [...v.cards]
        const [item] = copy.splice(idx, 1)
        copy.splice(target, 0, item)
        return { ...v, cards: copy }
      }),
    }))
  }, [])

  const moveCardTo = useCallback((viewId: string, cardId: string, targetId: string, before: boolean) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, cards: moveNextTo(v.cards, cardId, targetId, before) } : v)),
    }))
  }, [])

  const setCards = useCallback((viewId: string, cards: DashboardCardConfig[]) => {
    setLayout((prev) => ({ ...prev, views: prev.views.map((v) => (v.id === viewId ? { ...v, cards } : v)) }))
  }, [])

  const placeCards = useCallback((viewId: string, places: Places) => {
    setLayout((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, cards: withPlaces(v.cards, places) } : v)),
    }))
  }, [])

  return {
    setupDone: layout.setupDone,
    views: layout.views,
    activeTab: layout.activeTab,
    collapsedCards: layout.collapsedCards,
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
  }
}
