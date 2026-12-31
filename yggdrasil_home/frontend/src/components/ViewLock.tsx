import { useEffect, useState } from 'react'
import { Delete, Lock, LockOpen } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { openView, setViewPin } from '../services/serverSync'
import type { DashboardCardConfig } from '../types/layout'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'] as const

/** Shown in place of the cards until the right PIN is entered. The server checks it. */
export function ViewUnlock({ id, name, onOpened }: {
  id: string
  name: string
  onOpened: (cards: DashboardCardConfig[]) => void
}) {
  const { t } = useLanguage()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const press = async (key: string) => {
    if (busy || wait) return
    if (key === 'delete') {
      setPin(pin.slice(0, -1))
      return
    }
    const next = pin + key
    setMessage('')
    setPin(next)
    if (next.length < 4) return
    setBusy(true)
    const result = await openView(id, next)
    setBusy(false)
    setPin('')
    if ('cards' in result) onOpened(result.cards)
    else if ('wait' in result) setWait(result.wait)
    else setMessage('left' in result ? t.viewLock.wrong(result.left) : t.viewLock.failed)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^[0-9]$/.test(event.key)) void press(event.key)
      else if (event.key === 'Backspace') void press('delete')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <section className="glass-card rounded-2xl p-6 sm:p-10 flex flex-col items-center gap-5 text-center">
      <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center">
        <Lock className="w-6 h-6" />
      </div>
      <div>
        <h2 className="text-lg font-semibold text-white">{name}</h2>
        <p className="text-sm text-slate-400">{t.viewLock.enter}</p>
      </div>
      <div role="img" aria-label={t.viewLock.entered(pin.length)} className="flex gap-4">
        {[0, 1, 2, 3].map(index => (
          <span key={index} className={`w-4 h-4 rounded-full border ${index < pin.length ? 'bg-cyan-400 border-cyan-400' : 'border-slate-600'}`} />
        ))}
      </div>
      <p role="alert" className="min-h-5 text-sm text-amber-300">
        {wait ? t.viewLock.wait(wait) : message}
      </p>
      <div className="grid grid-cols-3 gap-3">
        {KEYS.map((key, index) => key === '' ? <span key={index} /> : (
          <button
            key={index}
            type="button"
            disabled={busy || wait > 0}
            aria-label={key === 'delete' ? t.viewLock.erase : key}
            onClick={() => void press(key)}
            className="w-20 h-16 rounded-2xl bg-slate-900/80 border border-slate-700 text-2xl font-semibold text-slate-100 flex items-center justify-center active:bg-cyan-500/25 transition cursor-pointer disabled:opacity-40"
          >
            {key === 'delete' ? <Delete className="w-6 h-6" /> : key}
          </button>
        ))}
      </div>
    </section>
  )
}

/** For administrators: sets, changes or removes the PIN of a view. */
export function ViewPinDialog({ id, name, locked, onClose, onSaved }: {
  id: string
  name: string
  locked: boolean
  onClose: () => void
  onSaved: (locked: boolean) => void
}) {
  const { t } = useLanguage()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const save = async (value: string | null) => {
    setBusy(true)
    setFailed(false)
    try {
      await setViewPin(id, value)
      onSaved(value !== null)
      onClose()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-label={t.viewLock.title}
        className="w-full max-w-md rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl p-5 space-y-4 text-xs text-slate-300"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          void save(pin)
        }}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          {locked ? <Lock className="w-5 h-5 text-cyan-400" /> : <LockOpen className="w-5 h-5 text-cyan-400" />}
          {t.viewLock.title}: {name}
        </h2>
        <p className="leading-relaxed">{t.viewLock.help}</p>
        <label className="flex flex-col items-start gap-1.5">
          <span className="font-medium">{locked ? t.viewLock.newPin : t.viewLock.pin}</span>
          <input
            autoFocus
            required
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="off"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/[^0-9]/g, ''))}
            className="w-32 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 font-mono text-lg tracking-[0.4em] text-white"
          />
        </label>
        <p className="text-[11px] text-slate-400 leading-relaxed">{t.viewLock.limits}</p>
        {failed && <p role="alert" className="text-amber-300">{t.viewLock.notSaved}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {locked && (
            <button type="button" disabled={busy} onClick={() => void save(null)}
              className="mr-auto px-4 py-2 rounded-xl font-semibold bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25 cursor-pointer disabled:opacity-40">
              {t.viewLock.remove}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl hover:bg-slate-800 cursor-pointer">{t.cancel}</button>
          <button type="submit" disabled={busy || pin.length !== 4}
            className="px-4 py-2 rounded-xl font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-40">
            {t.viewLock.save}
          </button>
        </div>
      </form>
    </div>
  )
}
