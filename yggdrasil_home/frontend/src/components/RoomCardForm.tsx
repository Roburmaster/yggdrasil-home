import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { CardWidth, DashboardCardConfig, EntityCardInput } from '../types/layout'
import type { HAStructureSnapshot } from '../utils/haFloorplanImport'
import { cardEntityIds, commonName } from '../utils/sensors'
import { areaEntities, fitsRoom, MAX_ROOM_ENTITIES } from '../utils/showcase'
import { LazyShowcase } from './LazyShowcase'
import type { ShowcaseContext } from './showcase/parts'

interface RoomCardFormProps {
  editing: DashboardCardConfig | null
  structure: HAStructureSnapshot | null
  context: ShowcaseContext
  onSave: (input: EntityCardInput) => void
}

/** Pick a Home Assistant area to fill the card, then add or remove devices. */
export function RoomCardForm({ editing, structure, context, onSave }: RoomCardFormProps) {
  const { t } = useLanguage()
  const { states } = context
  const [selected, setSelected] = useState<string[]>(() => (editing ? cardEntityIds(editing) : []))
  const [typedTitle, setTypedTitle] = useState<string | null>(editing?.customTitle ?? null)
  const [area, setArea] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [width, setWidth] = useState<CardWidth>(editing?.width ?? 'full')
  const nameOf = (id: string) => String(states[id]?.attributes.friendly_name ?? id)

  const areas = useMemo(
    () => (structure?.areas ?? [])
      .map(item => ({ ...item, ids: areaEntities(item.area_id, structure!, states) }))
      .filter(item => item.ids.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name)),
    // The choices only change with the registry, not with every state update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [structure]
  )
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = Object.values(states).filter(entity => fitsRoom(entity.entity_id, entity))
    const found = q
      ? all.filter(entity => entity.entity_id.includes(q) || String(entity.attributes.friendly_name ?? '').toLowerCase().includes(q))
      : all
    return found.map(entity => entity.entity_id)
      .sort((a, b) => Number(selected.includes(b)) - Number(selected.includes(a)) || a.localeCompare(b)).slice(0, 60)
  }, [states, query, selected])

  const suggestion = areas.find(item => item.area_id === area)?.name || commonName(selected.map(nameOf)) || t.showcase.roomTitle
  const title = typedTitle ?? suggestion
  const input: EntityCardInput = {
    entityId: selected[0] ?? '', entityStyle: 'room', width, extraEntityIds: selected.slice(1), customTitle: title.trim() || suggestion,
  }
  const toggle = (id: string) => setSelected(old =>
    old.includes(id) ? old.filter(item => item !== id) : old.length < MAX_ROOM_ENTITIES ? [...old, id] : old)

  return (
    <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); if (selected.length) onSave(input) }}>
      {areas.length > 0 && (
        <div>
          <span className="text-xs text-slate-400 block mb-1.5">{t.showcase.fromArea}</span>
          <div className="flex flex-wrap gap-1.5">
            {areas.map(item => (
              <button key={item.area_id} type="button" aria-pressed={area === item.area_id}
                onClick={() => { setArea(item.area_id); setSelected(item.ids); setTypedTitle(null) }}
                className={`min-h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer ${area === item.area_id ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-100' : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'}`}>
                {item.name} <span className="text-slate-500 tabular-nums">{item.ids.length}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input type="text" value={query} onChange={event => setQuery(event.target.value)} placeholder={t.searchEntitiesPlaceholder}
          className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
      </div>
      <div>
        <span className="text-xs text-slate-400 block mb-1.5 tabular-nums">{t.showcase.chosen(selected.length, MAX_ROOM_ENTITIES)}</span>
        <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/70">
          {candidates.length === 0 && <div className="p-4 text-xs text-slate-500 text-center">{t.noEntitiesMatch}</div>}
          {candidates.map(id => {
            const on = selected.includes(id)
            return (
              <button key={id} type="button" aria-pressed={on} disabled={!on && selected.length >= MAX_ROOM_ENTITIES} onClick={() => toggle(id)}
                className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left cursor-pointer disabled:opacity-40 ${on ? 'bg-cyan-500/15 text-white' : 'text-slate-300 hover:bg-slate-900/80'}`}>
                <span className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 ${on ? 'bg-cyan-400 border-cyan-400 text-slate-950' : 'border-slate-600'}`}>
                  {on && <Check className="w-3 h-3" strokeWidth={3} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium truncate">{nameOf(id)}</span>
                  <span className="block text-[10px] text-slate-500 truncate">{id}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
      {selected.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">
              <span className="block mb-1">{t.customTitleLabel}</span>
              <input type="text" value={title} onChange={event => setTypedTitle(event.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500" />
            </label>
            {!editing && <div role="group" aria-label={t.cardWidthLabel}>
              <span className="text-xs text-slate-400 block mb-1">{t.cardWidthLabel}</span>
              <div className="flex gap-1.5">
                {([['half', t.widthHalf], ['full', t.widthFull]] as const).map(([option, name]) => (
                  <button key={option} type="button" aria-pressed={option === width} onClick={() => setWidth(option)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${option === width ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200' : 'bg-slate-950 border-slate-700 text-slate-400'}`}>
                    {name}
                  </button>
                ))}
              </div>
            </div>}
          </div>
          <div>
            <span className="text-xs text-slate-400 block mb-1.5">{t.sensor.preview}</span>
            <div inert className="flex"><LazyShowcase card={{ ...input, id: 'preview', type: 'entity' }} context={context} /></div>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer">
              {editing ? t.sensor.saveCard : t.addToViewBtn}
            </button>
          </div>
        </>
      )}
    </form>
  )
}
