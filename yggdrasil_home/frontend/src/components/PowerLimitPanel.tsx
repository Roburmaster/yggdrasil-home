import { useState } from 'react'
import { Gauge } from 'lucide-react'
import { validLimit } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import { formatNumberNb } from '../utils/format'

const CHOICES = [2, 5, 10, 15, 20]
const field = 'rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-slate-100'

/** The power limit of this household. Cards, charts and texts follow it. */
export function PowerLimitPanel({ limitKw, onChange }: { limitKw: number | null; onChange: (limitKw: number | null) => void }) {
  const { t, locale } = useLanguage()
  const [own, setOwn] = useState(limitKw !== null && !CHOICES.includes(limitKw))
  const [text, setText] = useState(limitKw === null ? '' : String(limitKw))
  const number = Number(text.replace(',', '.'))
  const kw = (value: number) => formatNumberNb(value, Number.isInteger(value) ? 0 : 1, locale) + ' kW'

  const choose = (value: string) => {
    setOwn(value === 'own')
    if (value === 'own') return
    const next = value ? Number(value) : null
    setText(value)
    onChange(next)
  }
  const storeOwn = () => {
    if (validLimit(number) && number !== limitKw) onChange(Math.round(number * 10) / 10)
  }

  return (
    <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 text-xs space-y-2">
      <h3 className="flex items-center gap-1.5 font-semibold text-cyan-200">
        <Gauge className="w-3.5 h-3.5 text-cyan-400" />
        {t.powerLimit.title}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <select className={field} aria-label={t.powerLimit.title} value={own ? 'own' : limitKw ?? ''} onChange={event => choose(event.target.value)}>
          <option value="">{t.powerLimit.none}</option>
          {CHOICES.map(value => <option key={value} value={value}>{kw(value)}</option>)}
          <option value="own">{t.powerLimit.own}</option>
        </select>
        {own && (
          <label className="flex items-center gap-2 text-slate-300">
            <input
              className={field + ' w-20'}
              inputMode="decimal"
              aria-label={t.powerLimit.own}
              value={text}
              onChange={event => setText(event.target.value)}
              onBlur={storeOwn}
              onKeyDown={event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                storeOwn()
              }}
            />
            kW
          </label>
        )}
      </div>
      {own && !validLimit(number) && <p role="alert" className="text-amber-300">{t.powerLimit.range}</p>}
      <p className="text-slate-400 leading-relaxed">{t.powerLimit.help}</p>
      <p className="text-slate-400 leading-relaxed">{t.powerLimit.automations}</p>
    </section>
  )
}
