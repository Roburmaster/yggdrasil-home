import { ShieldAlert, TriangleAlert } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { CutStatus } from '../utils/cutStatus'

/** Tells on the meters that automations hold devices back, or are about to. */
export function CutNotice({ status, names, cutAt }: { status: CutStatus; names: string[]; cutAt: string }) {
  const { t } = useLanguage()
  const active = status.level === 'active'
  const Icon = active ? ShieldAlert : TriangleAlert
  return (
    <div
      role="status"
      data-cut={status.level}
      className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl border text-xs ${
        active ? 'bg-rose-500/15 border-rose-500/45 text-rose-100' : 'bg-amber-500/12 border-amber-500/40 text-amber-100'
      }`}
    >
      <Icon className={`w-4 h-4 mt-px shrink-0 ${active ? 'text-rose-300 motion-safe:animate-pulse' : 'text-amber-300'}`} />
      <div className="min-w-0">
        <strong className="font-semibold">{active ? t.cutNotice.active : status.level === 'due' ? t.cutNotice.due : t.cutNotice.near}</strong>
        <p className="mt-0.5 opacity-90 break-words">
          {active ? (names.length > 0 ? t.cutNotice.held(names.join(', ')) : t.cutNotice.holding) : t.cutNotice.startsAt(cutAt)}
        </p>
      </div>
    </div>
  )
}
