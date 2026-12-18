import { useMemo, useState } from 'react'
import {
  Cpu,
  Droplets,
  Flame,
  Gauge,
  Lightbulb,
  MapPin,
  Plug,
  Radio,
  Search,
  Thermometer,
  X,
} from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { FloorplanNode, FloorplanNodeIcon } from '../types/floorplan'
import type { HAEntityState } from '../types/ha'

interface AddFloorplanNodeModalProps {
  open: boolean
  onClose: () => void
  states: Record<string, HAEntityState>
  onAdd: (node: Omit<FloorplanNode, 'id'>) => void
}

const ICONS: Array<{ id: FloorplanNodeIcon; label: string; icon: typeof Flame }> = [
  { id: 'heater', label: 'Ovn', icon: Flame },
  { id: 'meter', label: 'Måler', icon: Gauge },
  { id: 'plug', label: 'Plugg', icon: Plug },
  { id: 'boiler', label: 'VVB', icon: Droplets },
  { id: 'light', label: 'Lys', icon: Lightbulb },
  { id: 'thermostat', label: 'Temp', icon: Thermometer },
  { id: 'router', label: 'Zigbee', icon: Radio },
  { id: 'sensor', label: 'Sensor', icon: Cpu },
]

export function AddFloorplanNodeModal({ open, onClose, states, onAdd }: AddFloorplanNodeModalProps) {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const [entityId, setEntityId] = useState('')
  const [label, setLabel] = useState('')
  const [shortLabel, setShortLabel] = useState('')
  const [icon, setIcon] = useState<FloorplanNodeIcon>('heater')
  const [linkedControlEntityId, setLinkedControlEntityId] = useState('')
  const [isHub, setIsHub] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.values(states)
      .filter((e) => {
        if (!q) return true
        const fn = String(e.attributes.friendly_name ?? '').toLowerCase()
        return e.entity_id.toLowerCase().includes(q) || fn.includes(q)
      })
      .sort((a, b) => a.entity_id.localeCompare(b.entity_id))
      .slice(0, 60)
  }, [states, query])

  const controlEntities = useMemo(
    () =>
      Object.values(states)
        .filter((e) => /^(climate|switch|light|input_boolean)\./.test(e.entity_id))
        .sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
    [states]
  )

  if (!open) return null

  const handleSelect = (e: HAEntityState) => {
    setEntityId(e.entity_id)
    const fn = String(e.attributes.friendly_name ?? e.entity_id)
    setLabel(fn)
    setShortLabel(fn.length > 10 ? fn.split(/\s+/).slice(0, 2).join(' ').slice(0, 10).trim() : fn)
    const id = e.entity_id.toLowerCase()
    if (id.startsWith('climate.') || id.includes('ovn') || id.includes('heater')) {
      setIcon('heater')
      if (id.startsWith('climate.')) setLinkedControlEntityId(e.entity_id)
    } else if (id.startsWith('light.')) {
      setIcon('light')
      setLinkedControlEntityId(e.entity_id)
    } else if (id.includes('temp')) {
      setIcon('thermostat')
    } else if (id.includes('plug') || id.includes('4512766') || id.startsWith('switch.')) {
      setIcon('plug')
      if (id.startsWith('switch.')) setLinkedControlEntityId(e.entity_id)
    } else if (id.includes('eva') || id.includes('meter')) {
      setIcon('meter')
    } else {
      setIcon('sensor')
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!entityId) return
    onAdd({
      label: label.trim() || entityId,
      shortLabel: shortLabel.trim() || undefined,
      scale: 1,
      entityId,
      linkedControlEntityId: linkedControlEntityId || undefined,
      icon,
      isHub,
      x: 50,
      y: 50,
    })
    setEntityId('')
    setLabel('')
    setShortLabel('')
    setLinkedControlEntityId('')
    setIsHub(false)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">{t.addNodeModalTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto flex flex-col gap-4">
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

          <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/70">
            {filtered.map((e) => {
              const selected = entityId === e.entity_id
              const unit = String(e.attributes.unit_of_measurement ?? '')
              return (
                <button
                  key={e.entity_id}
                  type="button"
                  onClick={() => handleSelect(e)}
                  className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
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
            })}
          </div>

          {entityId && (
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.fullNameField}</label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.shortLabelField}</label>
                  <input
                    type="text"
                    maxLength={14}
                    value={shortLabel}
                    onChange={(e) => setShortLabel(e.target.value)}
                    placeholder="TV-ovn"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1.5">{t.nodeIconLabel}</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {ICONS.map((item) => {
                    const Icon = item.icon
                    const active = icon === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setIcon(item.id)}
                        className={`px-2 py-2 rounded-lg border text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.nodeLinkedControlLabel}</label>
                <select
                  value={linkedControlEntityId}
                  onChange={(e) => setLinkedControlEntityId(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="">{t.nodeNoneOption}</option>
                  {controlEntities.map((c) => (
                    <option key={c.entity_id} value={c.entity_id}>
                      {String(c.attributes.friendly_name ?? c.entity_id)} ({c.entity_id})
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isHub}
                  onChange={(e) => setIsHub(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>{t.nodeHubLabel}</span>
              </label>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  {t.placeOnMapBtn}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
