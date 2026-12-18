import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, CheckCheck, ExternalLink, Map as MapIcon, PlusCircle, Radio, RefreshCw, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { saveShared, shared } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'
import type { HAAreaRegistryEntry, HAEntityRegistryEntry } from '../utils/haFloorplanImport'
import {
  acknowledgeAll,
  deviceName,
  dismissOne,
  firstRunStored,
  hasCreatedAt,
  integrationOf,
  newDevices,
  parseStored,
} from './model'
import NetworkMap from './NetworkMap'
import PairingPanel from './PairingPanel'
import type { RatatoskApi, RatatoskDevice, RatatoskStored, ZhaDevice } from './types'
import { ratatoskButton } from './ui'

interface Props {
  api: RatatoskApi | null
  states: Record<string, HAEntityState>
  /** Live mode is connecting; show a waiting state instead of "unavailable". */
  connecting: boolean
}

type Tab = 'inbox' | 'map' | 'pair'

function initialStored(isDemo: boolean): RatatoskStored {
  if (!isDemo) {
    const stored = parseStored(shared.ratatosk)
    if (stored) return stored
  }
  return firstRunStored(Math.floor(Date.now() / 1000))
}

export default function RatatoskView({ api, states, connecting }: Props) {
  const { t } = useLanguage()
  const r = t.ratatosk
  const [tab, setTab] = useState<Tab>('inbox')
  const [devices, setDevices] = useState<RatatoskDevice[] | null>(null)
  const [areas, setAreas] = useState<HAAreaRegistryEntry[]>([])
  const [entities, setEntities] = useState<HAEntityRegistryEntry[]>([])
  const [registryError, setRegistryError] = useState(false)
  const [zha, setZha] = useState<ZhaDevice[] | null>(null)
  const [zhaState, setZhaState] = useState<'idle' | 'loading' | 'missing' | 'error'>('idle')
  const [stored, setStored] = useState<RatatoskStored>(() => initialStored(Boolean(api?.demo)))
  const [focus, setFocus] = useState<string | null>(null)
  const [pairVia, setPairVia] = useState<string | undefined>()
  const apiRef = useRef(api)
  apiRef.current = api

  // Persist the one-week first-run baseline only in live mode (never pollute shared server storage from Demo mode).
  useEffect(() => {
    if (!api || api.demo) return
    if (!parseStored(shared.ratatosk)) {
      saveShared('ratatosk', stored)
    }
  }, [api, stored])

  const loadRegistry = useCallback(async () => {
    if (!api) return
    try {
      const [d, a, e] = await Promise.all([api.listDevices(), api.listAreas(), api.listEntities()])
      if (apiRef.current !== api) return
      setDevices(d)
      setAreas(a)
      setEntities(e)
      setRegistryError(false)
    } catch {
      if (apiRef.current === api) setRegistryError(true)
    }
  }, [api])

  const loadZha = useCallback(async () => {
    if (!api) return
    setZhaState('loading')
    try {
      const list = await api.zhaDevices()
      if (apiRef.current !== api) return
      setZha(list)
      setZhaState('idle')
    } catch (err) {
      if (apiRef.current !== api) return
      const message = err instanceof Error ? err.message.toLowerCase() : ''
      setZhaState(message.includes('unknown command') || message.includes('unknown_command') ? 'missing' : 'error')
    }
  }, [api])

  // Initial load plus live registry events. Re-runs after every reconnect (new api object).
  useEffect(() => {
    if (!api) return undefined
    let stop: (() => Promise<void>) | undefined
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    void loadRegistry()
    void loadZha()
    api.watchRegistry(() => {
      clearTimeout(timer)
      timer = setTimeout(() => { void loadRegistry() }, 400)
    }).then(fn => {
      if (cancelled) void fn()
      else stop = fn
    }).catch(() => undefined)
    return () => {
      cancelled = true
      clearTimeout(timer)
      void stop?.()
    }
  }, [api, loadRegistry, loadZha])

  const updateStored = (next: RatatoskStored) => {
    setStored(next)
    if (!api?.demo) saveShared('ratatosk', next)
  }

  const fresh = useMemo(() => (devices ? newDevices(devices, stored) : []), [devices, stored])
  const areaName = useMemo(() => new Map(areas.map(a => [a.area_id, a.name])), [areas])

  if (!api) {
    return (
      <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
        {connecting ? r.waiting : r.unavailable}
      </div>
    )
  }

  const tabs: Array<{ id: Tab; label: string; icon: typeof BellRing; badge?: number }> = [
    { id: 'inbox', label: r.tabInbox, icon: BellRing, badge: fresh.length },
    { id: 'map', label: r.tabMap, icon: MapIcon },
    { id: 'pair', label: r.tabPair, icon: PlusCircle },
  ]

  return (
    <section className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Radio className="w-4 h-4 text-lime-300" />
            {r.title}
          </h2>
          <p className="text-xs text-slate-400 mt-1">{r.subtitle}</p>
          {api.demo && <p className="text-[11px] text-amber-300 mt-1">{r.demoNote}</p>}
        </div>
        <div className="flex gap-1.5 flex-wrap" role="tablist">
          {tabs.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 border transition cursor-pointer ${
                tab === id
                  ? 'bg-lime-500/15 border-lime-400/50 text-lime-100'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {Boolean(badge) && (
                <span className="px-1.5 rounded-md bg-lime-500/25 text-lime-200 text-[10px] tabular-nums">{badge}</span>
              )}
            </button>
          ))}
        </div>
      </header>

      {registryError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-2">
          {r.loadFailed}
          <button type="button" className={ratatoskButton} onClick={() => void loadRegistry()}>
            <RefreshCw className="w-3.5 h-3.5" /> {r.retry}
          </button>
        </div>
      )}

      {tab === 'inbox' && (
        <Inbox
          api={api}
          devices={devices}
          fresh={fresh}
          areas={areas}
          entities={entities}
          states={states}
          onAckAll={() => devices && updateStored(acknowledgeAll(devices, Math.floor(Date.now() / 1000)))}
          onDismiss={id => updateStored(dismissOne(stored, id))}
          onShowOnMap={ieee => { setFocus(ieee); setTab('map') }}
          zhaAvailable={Boolean(zha?.length)}
        />
      )}
      {tab === 'map' && (
        <NetworkMap
          api={api}
          devices={zha}
          state={zhaState}
          areaName={areaName}
          focus={focus}
          onFocus={setFocus}
          onReload={loadZha}
          onPairVia={ieee => { setPairVia(ieee); setTab('pair') }}
        />
      )}
      {tab === 'pair' && (
        <PairingPanel
          api={api}
          devices={zha}
          state={zhaState}
          via={pairVia}
          onVia={setPairVia}
          onReady={() => { void loadRegistry(); void loadZha() }}
          onInbox={() => setTab('inbox')}
        />
      )}
    </section>
  )
}

interface InboxProps {
  api: RatatoskApi
  devices: RatatoskDevice[] | null
  fresh: RatatoskDevice[]
  areas: HAAreaRegistryEntry[]
  entities: HAEntityRegistryEntry[]
  states: Record<string, HAEntityState>
  onAckAll: () => void
  onDismiss: (deviceId: string) => void
  onShowOnMap: (ieee: string) => void
  zhaAvailable: boolean
}

function Inbox({ api, devices, fresh, areas, entities, states, onAckAll, onDismiss, onShowOnMap, zhaAvailable }: InboxProps) {
  const { t } = useLanguage()
  const r = t.ratatosk
  if (!devices) return <p className="text-sm text-slate-400">{r.waiting}</p>
  if (!hasCreatedAt(devices)) return <p className="text-sm text-amber-200">{r.noCreatedAt}</p>
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-200 font-semibold">
          {fresh.length ? r.inboxCount(fresh.length) : r.inboxEmpty}
          <span className="ml-2 text-[11px] font-normal text-emerald-300/80">● {r.live}</span>
        </p>
        {fresh.length > 0 && (
          <button type="button" className={ratatoskButton} onClick={onAckAll}>
            <CheckCheck className="w-3.5 h-3.5" /> {r.ackAll}
          </button>
        )}
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {fresh.map(device => (
          <InboxCard
            key={device.id}
            api={api}
            device={device}
            areas={areas}
            entities={entities.filter(e => e.device_id === device.id)}
            states={states}
            onDismiss={() => onDismiss(device.id)}
            onShowOnMap={zhaAvailable && integrationOf(device) === 'zha'
              ? () => onShowOnMap(String(device.identifiers?.find(id => id[0] === 'zha')?.[1] ?? '').toLowerCase())
              : undefined}
          />
        ))}
      </ul>
    </div>
  )
}

interface CardProps {
  api: RatatoskApi
  device: RatatoskDevice
  areas: HAAreaRegistryEntry[]
  entities: HAEntityRegistryEntry[]
  states: Record<string, HAEntityState>
  onDismiss: () => void
  onShowOnMap?: () => void
}

function InboxCard({ api, device, areas, entities, states, onDismiss, onShowOnMap }: CardProps) {
  const { t, locale } = useLanguage()
  const r = t.ratatosk
  const [name, setName] = useState(device.name_by_user ?? '')
  const [area, setArea] = useState(device.area_id ?? '')
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle')
  const dirty = name.trim() !== (device.name_by_user ?? '') || area !== (device.area_id ?? '')
  const integration = integrationOf(device)
  const url = api.deviceUrl?.(device.id) ?? null
  const added = typeof device.created_at === 'number'
    ? new Date(device.created_at * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
    : ''

  async function save() {
    if (saving === 'busy') return
    setSaving('busy')
    try {
      await api.updateDevice(device.id, { name_by_user: name.trim() || null, area_id: area || null })
      setSaving('saved')
    } catch {
      setSaving('failed')
    }
  }

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white truncate">{deviceName(device)}</p>
          <p className="text-[11px] text-slate-400 truncate">
            {[device.manufacturer, device.model].filter(Boolean).join(' · ')}
          </p>
          <p className="text-[11px] text-slate-500">{r.added} {added} · {r.entities(entities.length)}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {integration && (
            <span className="px-1.5 py-0.5 rounded-md bg-slate-800 text-[10px] uppercase tracking-wide text-slate-300">{integration}</span>
          )}
          <button type="button" title={r.dismiss} aria-label={r.dismiss} onClick={onDismiss}
            className="p-1 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {entities.length > 0 && (
        <ul className="text-[11px] text-slate-400 flex flex-col gap-0.5">
          {entities.slice(0, 4).map(e => (
            <li key={e.entity_id} className="flex justify-between gap-2">
              <span className="truncate font-mono">{e.entity_id}</span>
              <span className="text-slate-300 shrink-0">
                {states[e.entity_id] ? `${states[e.entity_id].state} ${String(states[e.entity_id].attributes.unit_of_measurement ?? '')}`.trim() : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-slate-400 flex flex-col gap-1">
          {r.nameLabel}
          <input
            value={name}
            placeholder={device.name ?? ''}
            maxLength={100}
            onChange={e => { setName(e.target.value); setSaving('idle') }}
            className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white"
          />
        </label>
        <label className="text-[11px] text-slate-400 flex flex-col gap-1">
          {r.areaLabel}
          <select
            value={area}
            onChange={e => { setArea(e.target.value); setSaving('idle') }}
            className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white"
          >
            <option value="">{r.noArea}</option>
            {areas.map(a => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ratatoskButton} disabled={!dirty || saving === 'busy'} onClick={() => void save()}>
          {r.save}
        </button>
        {saving === 'saved' && <span className="text-[11px] text-emerald-300">{r.saved}</span>}
        {saving === 'failed' && <span className="text-[11px] text-rose-300">{r.saveFailed}</span>}
        {onShowOnMap && (
          <button type="button" className={ratatoskButton} onClick={onShowOnMap}>
            <MapIcon className="w-3.5 h-3.5" /> {r.showOnMap}
          </button>
        )}
        {url && (
          <a href={url} target={url.startsWith('/') ? '_top' : '_blank'} rel="noopener noreferrer" className={ratatoskButton}>
            <ExternalLink className="w-3.5 h-3.5" /> {r.openInHa}
          </a>
        )}
      </div>
    </li>
  )
}
