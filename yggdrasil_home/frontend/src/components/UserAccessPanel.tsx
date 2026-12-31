import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { saveUserAccess, shared } from '../services/serverSync'
import type { DashboardViewConfig } from '../types/layout'
import { DEFAULT_USER_ACCESS, USER_CONTROLS, USER_MODULES, type UserAccess } from '../utils/userAccess'

function toggled<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter(other => other !== item) : [...list, item]
}

export function Choice({ label, checked, disabled, onChange }: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: () => void
}) {
  return (
    <label className={`flex items-center gap-2 py-1 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" className="accent-cyan-400 w-4 h-4 shrink-0" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="break-words min-w-0">{label}</span>
    </label>
  )
}

export type SaveResult = 'idle' | 'busy' | 'done' | 'conflict' | 'failed'

/** Which views, modules and controls someone with limited access gets. */
export function AccessFields({ views, value, onChange: change }: {
  views: DashboardViewConfig[]
  value: UserAccess
  onChange: (next: Partial<UserAccess>) => void
}) {
  const { t } = useLanguage()
  const visibleViews = views.filter(view => !value.hiddenViews.includes(view.id))
  const moduleNames = {
    floorplan: t.navFloorplan,
    consumers: t.navConsumers,
    load: t.loadControl.title,
    vanaheim: t.navVanaheim,
    heimdall: t.heimdall.tab,
    activity: t.activityLog.tab,
  }

  return (
    <>
        <div role="group" aria-label={t.userAccess.views}>
          <h4 className="font-semibold text-slate-300">{t.userAccess.views}</h4>
          {views.map(view => {
            const visible = visibleViews.includes(view)
            return (
              <Choice
                key={view.id}
                label={view.isDefaultOverview ? t.navOverview : view.name}
                checked={visible}
                disabled={visible && visibleViews.length === 1}
                onChange={() => change({ hiddenViews: toggled(value.hiddenViews, view.id) })}
              />
            )
          })}
          <p className="text-[11px] text-slate-400">{t.userAccess.viewsHelp}</p>
        </div>

        <div role="group" aria-label={t.userAccess.modules}>
          <h4 className="font-semibold text-slate-300">{t.userAccess.modules}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
            {USER_MODULES.map(id => (
              <Choice
                key={id}
                label={moduleNames[id]}
                checked={!value.hiddenModules.includes(id)}
                onChange={() => change({ hiddenModules: toggled(value.hiddenModules, id) })}
              />
            ))}
          </div>
        </div>

        <div role="group" aria-label={t.userAccess.controls}>
          <h4 className="font-semibold text-slate-300">{t.userAccess.controls}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
            {USER_CONTROLS.map(id => (
              <Choice
                key={id}
                label={t.userAccess[id]}
                checked={value.controls.includes(id)}
                onChange={() => change({ controls: toggled(value.controls, id) })}
              />
            ))}
          </div>
          <p className="text-[11px] text-slate-400">{t.userAccess.never}</p>
        </div>
    </>
  )
}

export function SaveRow({ changed, result, savedText, onSave, onCancel }: {
  changed: boolean
  result: SaveResult
  savedText?: string
  onSave: () => void
  onCancel: () => void
}) {
  const { t } = useLanguage()
  return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!changed}
          onClick={onSave}
          className="bg-cyan-400 text-slate-950 font-semibold rounded-lg px-3 py-2 cursor-pointer disabled:opacity-40"
        >
          {t.userAccess.save}
        </button>
        {changed && (
          <button type="button" className="cursor-pointer" onClick={onCancel}>
            {t.cancel}
          </button>
        )}
        <span role="status" className={result === 'done' ? 'text-emerald-300' : 'text-amber-300'}>
          {result === 'done' && (savedText ?? t.userAccess.saved)}
          {result === 'conflict' && t.userAccess.conflict}
          {result === 'failed' && t.userAccess.failed}
        </span>
      </div>
  )
}

export function UserAccessPanel({ views }: { views: DashboardViewConfig[] }) {
  const { t } = useLanguage()
  const [saved, setSaved] = useState<UserAccess>(() => shared.userAccess ?? DEFAULT_USER_ACCESS)
  const [draft, setDraft] = useState<UserAccess | null>(null)
  const [result, setResult] = useState<SaveResult>('idle')
  const value = draft ?? saved

  const change = (next: Partial<UserAccess>) => {
    setDraft({ ...value, ...next })
    setResult('idle')
  }

  const save = async () => {
    // Forget deleted views.
    const next = { ...value, hiddenViews: value.hiddenViews.filter(id => views.some(view => view.id === id)) }
    setResult('busy')
    try {
      await saveUserAccess(next)
      setSaved(next)
      setDraft(null)
      setResult('done')
    } catch (error) {
      setResult(error instanceof Error && error.message === '409' ? 'conflict' : 'failed')
    }
  }

  return (
    <details className="rounded-xl border border-slate-700 p-3 text-xs text-slate-200">
      <summary className="cursor-pointer font-semibold text-cyan-300">{t.userAccess.title}</summary>
      <p className="my-3 text-slate-400 leading-relaxed">{t.userAccess.help}</p>

      <fieldset disabled={result === 'busy'} className="space-y-3">
        <AccessFields views={views} value={value} onChange={change} />
        <SaveRow changed={Boolean(draft)} result={result} onSave={() => void save()} onCancel={() => { setDraft(null); setResult('idle') }} />
      </fieldset>
    </details>
  )
}
