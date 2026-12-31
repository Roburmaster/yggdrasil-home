import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { chooseChargingPlug, type PairedDevice } from '../services/serverSync'
import type { HAEntityState } from '../types/ha'

/** Battery of one tablet, and the smart plug that keeps it between 40 and 80 percent. */
export function TabletCharging({ device, states, changed }: {
  device: PairedDevice
  states: Record<string, HAEntityState>
  changed: () => void
}) {
  const { t } = useLanguage()
  const [failed, setFailed] = useState<'taken' | 'other' | null>(null)
  const { battery, charging } = device
  // Older versions of the app do not tell how the battery is doing.
  if (!battery && !charging) return null
  const plugs = Object.values(states)
    .filter((entity) => entity.entity_id.startsWith('switch.'))
    .map((entity) => ({ id: entity.entity_id, name: String(entity.attributes.friendly_name ?? entity.entity_id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const choose = async (plug: string) => {
    setFailed(null)
    try {
      await chooseChargingPlug(device.id, plug || null)
    } catch (error) {
      setFailed(error instanceof Error && error.message === '409' ? 'taken' : 'other')
    }
    changed()
  }
  return (
    <div className="text-[11px] text-slate-400 space-y-1 pt-1">
      {battery && <div>{t.charging.battery(battery.percent, battery.plugged)}</div>}
      <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{t.charging.label}</span>
        <select
          className="max-w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          aria-label={t.charging.label + ': ' + device.name}
          value={charging?.plug ?? ''}
          onChange={(event) => void choose(event.target.value)}
        >
          <option value="">{t.charging.none}</option>
          {charging && !plugs.some((plug) => plug.id === charging.plug) && <option value={charging.plug}>{charging.plug} ⚠</option>}
          {plugs.map((plug) => <option key={plug.id} value={plug.id}>{plug.name} · {plug.id}</option>)}
        </select>
      </label>
      {charging && !charging.problem && <p>{t.charging.active}</p>}
      {!charging && <p>{t.charging.help}</p>}
      {charging?.problem && (
        <p role="alert" className="text-amber-300">
          {charging.problem === 'unreachable' ? t.charging.unreachable : t.charging.noEffect}
        </p>
      )}
      {failed && <p role="alert" className="text-amber-300">{failed === 'taken' ? t.charging.taken : t.charging.failed}</p>}
    </div>
  )
}
