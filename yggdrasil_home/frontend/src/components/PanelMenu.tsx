import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, WifiOff } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

const PULL = 24 // pixels

/** The header and navigation of a wall tablet: a small handle at the top that is pulled or tapped open. */
export function PanelMenu({ title, open, onOpen, children }: {
  title: string
  open: boolean
  onOpen: (open: boolean) => void
  children: ReactNode
}) {
  const { t } = useLanguage()
  const start = useRef<number | null>(null)
  const pulled = useRef(false)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpen])

  const handle = (
    <button
      type="button"
      aria-expanded={open}
      aria-label={open ? t.panel.closeMenu : t.panel.openMenu}
      onPointerDown={(event) => {
        start.current = event.clientY
        pulled.current = false
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (start.current === null || pulled.current) return
        const moved = event.clientY - start.current
        if (open ? moved < -PULL : moved > PULL) {
          pulled.current = true
          onOpen(!open)
        }
      }}
      onPointerUp={() => { start.current = null }}
      onPointerCancel={() => { start.current = null }}
      onClick={() => {
        // A pull ends with a click on the same handle.
        if (pulled.current) pulled.current = false
        else onOpen(!open)
      }}
      className="touch-none select-none cursor-pointer mx-auto flex h-11 min-w-56 items-start justify-center"
    >
      <span className="flex h-7 items-center gap-2 rounded-b-xl border border-t-0 border-slate-700/80 bg-slate-900/95 px-4 text-xs font-semibold text-slate-300">
        {open ? <ChevronUp className="w-4 h-4 text-cyan-400" /> : <ChevronDown className="w-4 h-4 text-cyan-400" />}
        <span className="max-w-60 truncate">{open ? t.panel.closeMenu : title}</span>
      </span>
    </button>
  )

  return (
    <>
      {/* Room for the handle, so that it never covers a card at the top of the page. */}
      <div aria-hidden className="h-4" />
      {open && (
        <div aria-hidden className="fixed inset-0 z-40 bg-slate-950/60" onClick={() => onOpen(false)} />
      )}
      <div className="fixed inset-x-0 top-0 z-40 pointer-events-none">
        {open && (
          <div className="panel-menu pointer-events-auto mx-auto max-w-[1440px] max-h-[85vh] overflow-y-auto flex flex-col gap-2 p-3 rounded-b-2xl bg-[#080c14] shadow-2xl">
            {children}
          </div>
        )}
        <div className="pointer-events-none flex justify-center">
          <div className="pointer-events-auto">{handle}</div>
        </div>
      </div>
    </>
  )
}

/** A clock on black after a while without touch. It moves a little every minute to spare the screen. */
export function PanelClock({ now, night, onWake }: { now: Date; night: boolean; onWake: () => void }) {
  const { t, locale } = useLanguage()
  const minute = Math.floor(now.getTime() / 60000)
  return (
    <button
      type="button"
      data-panel-clock
      aria-label={t.panel.wake}
      onClick={onWake}
      className="fixed inset-0 z-[900] w-full bg-black cursor-pointer flex items-center justify-center"
    >
      <span
        className={`flex flex-col items-center gap-2 tabular-nums ${night ? 'text-slate-600' : 'text-slate-200'}`}
        style={{ transform: `translate(${((minute * 7) % 21) - 10}vw, ${((minute * 5) % 25) - 12}vh)` }}
      >
        <span className="text-[16vw] leading-none font-light">
          {now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
        </span>
        <span className="block text-[2.4vw] first-letter:uppercase">
          {now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
        </span>
      </span>
    </button>
  )
}

export function PanelOffline({ since }: { since: Date }) {
  const { t, locale } = useLanguage()
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-rose-500/50 bg-slate-950/95 px-4 py-2.5 text-sm font-semibold text-rose-200 shadow-xl"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>{t.panel.offline(since.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))}</span>
    </div>
  )
}
