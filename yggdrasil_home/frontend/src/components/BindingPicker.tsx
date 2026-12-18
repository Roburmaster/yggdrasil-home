import { useState } from 'react'
import { autoDetectEntityBindings, EMPTY_ENTITY_BINDINGS, type EntityBindings } from '../config/haEntities'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'

const units: Partial<Record<keyof EntityBindings, string[]>> = {
  totalPower: ['W', 'kW'], primaryClimatePower: ['W', 'kW'],
  voltage: ['V'], primaryClimateVoltage: ['V'],
  current: ['A'], primaryClimateCurrent: ['A'],
  cabinetTemp: ['°C'],
  hourlyForecastKwh: ['kWh', 'Wh'], totalEnergyKwh: ['kWh', 'Wh'],
  hourlyEnergyKwh: ['kWh', 'Wh'], dailyEnergyKwh: ['kWh', 'Wh'],
}

function matches(key: keyof EntityBindings, entity: HAEntityState) {
  const domain = entity.entity_id.split('.')[0]
  if (key === 'primaryClimate') return domain === 'climate'
  if (key === 'peakGuardToggle') return domain === 'input_boolean'
  if (key === 'savedTempHelper') return domain === 'input_number'
  return domain === 'sensor' && units[key]?.includes(String(entity.attributes.unit_of_measurement))
}

interface Props {
  bindings: EntityBindings
  states: Record<string, HAEntityState>
  onSave: (next: EntityBindings) => void
}

export function BindingPicker({ bindings, states, onSave }: Props) {
  const { t } = useLanguage()
  const [draft, setDraft] = useState<EntityBindings | null>(null)
  const selected = draft ?? bindings
  const [expanded, setExpanded] = useState(false)
  const entities = expanded ? Object.values(states) : []
  return <details onToggle={event => setExpanded(event.currentTarget.open)} className="rounded-xl border border-slate-700 p-3 text-xs text-slate-200">
    <summary className="cursor-pointer font-semibold text-cyan-300">{t.sensors.title}</summary>
    <p className="my-3 text-slate-400">{t.sensors.help}</p>
    <button type="button" className="underline text-cyan-300 mb-3"
      onClick={() => setDraft(autoDetectEntityBindings(states))}>{t.redetectSensorsBtn}</button>
    {expanded && (Object.keys(EMPTY_ENTITY_BINDINGS) as (keyof EntityBindings)[]).map(key => {
      const options = entities.filter(entity => matches(key, entity))
      const id = selected[key]
      return <label key={key} className="block mb-3">
        {t.sensors[key]}
        <select className="mt-1 block w-full rounded-lg p-2 bg-slate-950 border border-slate-700"
          value={id} onChange={event => setDraft({ ...selected, [key]: event.target.value })}>
          <option value="">{t.sensors.none}</option>
          {id && !options.some(e => e.entity_id === id) && <option value={id}>{id} ⚠</option>}
          {options.map(e => <option key={e.entity_id} value={e.entity_id}>
            {String(e.attributes.friendly_name ?? e.entity_id)} · {e.entity_id}
          </option>)}
        </select>
      </label>
    })}
    <button type="button" disabled={!draft} className="bg-cyan-400 text-slate-950 rounded-lg px-3 py-2 disabled:opacity-40"
      onClick={() => { onSave(selected); setDraft(null) }}>{t.sensors.save}</button>
    {draft && <button type="button" className="ml-4" onClick={() => setDraft(null)}>{t.cancel}</button>}
  </details>
}
