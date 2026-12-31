import { useEffect, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { pairedDevices, saveTabletAccess, shared, type PairedDevice } from '../services/serverSync'
import type { DashboardViewConfig } from '../types/layout'
import { DEFAULT_TABLET_PROFILE, type TabletAccess, type TabletProfile } from '../utils/userAccess'
import { AccessFields, Choice, SaveRow, type SaveResult } from './UserAccessPanel'

const field = 'rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-slate-100'

export function TabletAccessPanel({ views }: { views: DashboardViewConfig[] }) {
  const { t } = useLanguage()
  const [saved, setSaved] = useState<TabletAccess>(() => shared.tabletAccess ?? { shared: DEFAULT_TABLET_PROFILE, devices: {} })
  const [draft, setDraft] = useState<TabletAccess | null>(null)
  const [result, setResult] = useState<SaveResult>('idle')
  const [devices, setDevices] = useState<PairedDevice[]>([])
  const [listed, setListed] = useState(false)
  const [target, setTarget] = useState('')

  useEffect(() => {
    void pairedDevices().then(list => {
      setDevices(list)
      setListed(true)
    }).catch(() => {})
  }, [])

  const access = draft ?? saved
  const own = target ? access.devices[target] : undefined
  const value = own ?? access.shared
  const visibleViews = views.filter(view => !value.hiddenViews.includes(view.id))

  const update = (next: TabletAccess) => {
    setDraft(next)
    setResult('idle')
  }
  const store = (profile: TabletProfile) => update(target
    ? { ...access, devices: { ...access.devices, [target]: profile } }
    : { ...access, shared: profile })
  const change = (next: Partial<TabletProfile>) => store({ ...value, ...next })
  const useOwn = (enabled: boolean) => {
    if (enabled) return store(access.shared)
    const { [target]: _, ...rest } = access.devices
    update({ ...access, devices: rest })
  }

  const save = async () => {
    // Forget deleted views and devices that are no longer paired.
    const clean = (profile: TabletProfile): TabletProfile => ({
      ...profile,
      hiddenViews: profile.hiddenViews.filter(id => views.some(view => view.id === id)),
      startView: views.some(view => view.id === profile.startView) ? profile.startView : '',
      ...((!profile.nightFrom || !profile.nightTo) && { nightFrom: '', nightTo: '' }),
    })
    const next = {
      shared: clean(access.shared),
      devices: Object.fromEntries(Object.entries(access.devices)
        .filter(([id]) => !listed || devices.some(device => device.id === id))
        .map(([id, profile]) => [id, clean(profile)])),
    }
    setResult('busy')
    try {
      await saveTabletAccess(next)
      setSaved(next)
      setDraft(null)
      setResult('done')
    } catch (error) {
      setResult(error instanceof Error && error.message === '409' ? 'conflict' : 'failed')
    }
  }

  return (
    <details className="rounded-xl border border-slate-700 p-3 text-xs text-slate-200">
      <summary className="cursor-pointer font-semibold text-cyan-300">{t.panel.title}</summary>
      <p className="my-3 text-slate-400 leading-relaxed">{t.panel.help}</p>

      <fieldset disabled={result === 'busy'} className="space-y-3">
        {devices.length > 0 && (
          <div className="space-y-1">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-300">{t.panel.appliesTo}</span>
              <select className={field} value={target} onChange={event => setTarget(event.target.value)}>
                <option value="">{t.panel.all}</option>
                {devices.map(device => <option key={device.id} value={device.id}>{device.name}</option>)}
              </select>
            </label>
            {target && <Choice label={t.panel.own} checked={Boolean(own)} onChange={() => useOwn(!own)} />}
          </div>
        )}

        <fieldset disabled={Boolean(target) && !own} className="space-y-3 disabled:opacity-50">
          <AccessFields views={views} value={value} onChange={change} />

          <div role="group" aria-label={t.panel.behaviour} className="space-y-2">
            <h4 className="font-semibold text-slate-300">{t.panel.behaviour}</h4>
            <label className="flex flex-wrap items-center gap-2">
              <span>{t.panel.startView}</span>
              <select className={field} value={value.startView} onChange={event => change({ startView: event.target.value })}>
                <option value="">{t.panel.stay}</option>
                {visibleViews.map(view => (
                  <option key={view.id} value={view.id}>{view.isDefaultOverview ? t.navOverview : view.name}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <span>{t.panel.idle}</span>
              <select className={field} value={value.idleMinutes} onChange={event => change({ idleMinutes: Number(event.target.value) })}>
                {[...new Set([0, 1, 2, 5, 10, 15, 30, 60, value.idleMinutes])].sort((a, b) => a - b).map(minutes => (
                  <option key={minutes} value={minutes}>{minutes ? t.panel.minutes(minutes) : t.panel.never}</option>
                ))}
              </select>
            </label>
            <Choice label={t.panel.clock} checked={value.clock} disabled={!value.idleMinutes} onChange={() => change({ clock: !value.clock })} />
            <div className="flex flex-wrap items-center gap-2">
              <span>{t.panel.night}</span>
              <input type="time" aria-label={t.panel.nightFrom} className={field} value={value.nightFrom} onChange={event => change({ nightFrom: event.target.value })} />
              <span>–</span>
              <input type="time" aria-label={t.panel.nightTo} className={field} value={value.nightTo} onChange={event => change({ nightTo: event.target.value })} />
            </div>
            <p className="text-[11px] text-slate-400">{t.panel.nightHelp}</p>
          </div>
        </fieldset>

        <SaveRow changed={Boolean(draft)} result={result} savedText={t.panel.saved} onSave={() => void save()} onCancel={() => { setDraft(null); setResult('idle') }} />
      </fieldset>
    </details>
  )
}
