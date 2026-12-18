import { resetToFreshInstall, tabletUrl, renewalDue, type TabletStatus } from '../services/serverSync'
import { BindingPicker } from './BindingPicker'
import { PairingCode } from './SyncGate'
import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, KeyRound, Link2, Radio, RotateCcw, ShieldCheck, X } from 'lucide-react'
import type { EntityBindings } from '../config/haEntities'
import { useLanguage } from '../i18n/LanguageContext'
import type { ConnectionMode, ConnectionStatus, HAConnectionConfig, HAEntityState } from '../types/ha'

interface ConnectionModalProps {
  open: boolean
  onClose: () => void
  config: HAConnectionConfig
  bindings: EntityBindings
  onSave: (config: HAConnectionConfig) => void
  canPair?: boolean
  canReset?: boolean
  tablet?: TabletStatus
  onUpdateBindings: (next: EntityBindings) => void
  onReopenSetup?: () => void
  status: ConnectionStatus
  error: string | null
  haVersion: string
  states: Record<string, HAEntityState>
}

export function ConnectionModal({
  open,
  onClose,
  config,
  bindings,
  onSave,
  canPair,
  canReset,
  tablet,
  onUpdateBindings,
  onReopenSetup,
  status,
  error,
  haVersion,
  states,
}: ConnectionModalProps) {
  const { t, locale } = useLanguage()
  const [url, setUrl] = useState(config.url)
  const [token, setToken] = useState(config.token)
  const [mode, setMode] = useState<ConnectionMode>(config.mode)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setUrl(config.url)
      setToken(config.token)
      setMode(config.mode)
      setConfirmReset(false)
      setResetBusy(false)
      setResetError(null)
    }
  }, [open, config.url, config.token, config.mode])

  if (!open) return null

  const detectedCount = Object.values(bindings).filter((id) => Boolean(id && states[id])).length
  const totalSlots = Object.keys(bindings).length

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSave({
      url: url.trim() || 'http://homeassistant.local',
      token: token.trim(),
      mode,
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">{t.haConnTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'live'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.liveOption}
            </button>
            <button
              type="button"
              onClick={() => setMode('demo')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'demo'
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.demoOption}
            </button>
          </div>

          {mode === 'live' && (!tablet || config.token) && (
            <>
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5">
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                  {t.haUrlLabel}
                </label>
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://homeassistant.local"
                  className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['http://homeassistant.local', 'http://homeassistant.local:8123'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUrl(preset)}
                      className="text-[11px] px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40 transition cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  {t.tokenLabel}
                </label>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={t.tokenPlaceholder}
                  className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{t.tokenHelp}</p>
              </div>
            </>
          )}

          <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 text-xs flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t.currentStatus}</span>
              <span className="font-medium text-slate-200 flex items-center gap-1.5">
                {status === 'connected' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                )}
                {status} {haVersion ? `(${haVersion})` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t.detectedSensorsLabel}</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-cyan-300 tabular-nums">
                  {detectedCount} / {totalSlots}
                </span>
              </div>
            </div>
            {error && <div className="text-rose-400 mt-1 break-words">{error}</div>}
          </div>

          {tablet && <section className="rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs space-y-2">
            <h3 className="font-semibold text-slate-100">{t.tls.title}</h3>
            {tablet.state === 'ready' ? <>
              <a href={tabletUrl(tablet)} target="_blank" rel="noopener noreferrer"
                className="block break-all text-cyan-300 underline">{tabletUrl(tablet)}</a>
              <p className={renewalDue(tablet) ? 'text-amber-300' : 'text-slate-300'}>
                {t.tls.until} {new Date(tablet.expiresAt).toLocaleDateString(locale)}
                {renewalDue(tablet) && ' · ' + t.tls.renew}
              </p>
              {canPair && <PairingCode />}
            </> : <p className="text-amber-300">{t.tls[tablet.state]}</p>}
            {canPair && location.protocol !== 'https:' && <p className="text-amber-300">{t.tls.ingress}</p>}
          </section>}
          {status === 'connected' && mode === 'live' && config.mode === 'live' && (
            <BindingPicker states={states} bindings={bindings} onSave={onUpdateBindings} />
          )}

          <section className="rounded-xl bg-rose-950/20 border border-rose-500/30 p-3 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-rose-200">
                <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                <span>{t.factoryReset.title}</span>
              </div>
              {canReset && !confirmReset && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(true)
                    setResetError(null)
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 font-semibold transition cursor-pointer"
                >
                  {t.factoryReset.btn}
                </button>
              )}
            </div>
            <p className="text-slate-400 leading-relaxed">
              {canReset ? t.factoryReset.desc : t.factoryReset.ingressOnly}
            </p>
            {canReset && confirmReset && (
              <div className="rounded-lg bg-slate-950/80 border border-rose-500/40 p-2.5 space-y-2">
                <p className="text-rose-200 font-medium">{t.factoryReset.confirm}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => {
                      setResetBusy(true)
                      setResetError(null)
                      void resetToFreshInstall().catch(() => {
                        setResetBusy(false)
                        setResetError(t.factoryReset.error)
                      })
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold transition cursor-pointer disabled:opacity-40"
                  >
                    {resetBusy ? t.factoryReset.resetting : t.factoryReset.confirmBtn}
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => {
                      setConfirmReset(false)
                      setResetError(null)
                    }}
                    className="px-3 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
                  >
                    {t.cancel}
                  </button>
                </div>
                {resetError && <p className="text-amber-300">{resetError}</p>}
              </div>
            )}
          </section>

          <div className="flex items-start gap-2 text-[11px] text-slate-400 bg-slate-900/40 rounded-xl px-3 py-2 border border-slate-800/70">
            <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
            <span>{t.personalProjectNotice}</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                {tablet && !config.token ? t.tls.bridge : t.directLocalWs}
              </div>
              {onReopenSetup && (
                <button
                  type="button"
                  onClick={() => {
                    onReopenSetup()
                    onClose()
                  }}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 underline cursor-pointer"
                >
                  {t.resetSetupBtn}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={mode === 'live' && !tablet && !token.trim() && status !== 'connected'}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition cursor-pointer disabled:opacity-40"
              >
                {mode === 'live' ? t.connectBtn : t.useDemoBtn}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
