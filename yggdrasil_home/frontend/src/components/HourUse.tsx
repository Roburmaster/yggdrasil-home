import { useLanguage } from '../i18n/LanguageContext'
import { formatNumberNb } from '../utils/format'

/** The energy used so far in this clock hour, as a line on a meter. */
export function HourUse({ kwh, locale }: { kwh: number | null; locale: string }) {
  const { t } = useLanguage()
  return (
    <div className="w-full flex flex-wrap items-center justify-between gap-x-3 text-xs tabular-nums">
      <span className="text-slate-400">{t.cardForm.hourUse}</span>
      <strong className="text-slate-100">{kwh === null ? '—' : `${formatNumberNb(kwh, 2, locale)} kWh`}</strong>
    </div>
  )
}
