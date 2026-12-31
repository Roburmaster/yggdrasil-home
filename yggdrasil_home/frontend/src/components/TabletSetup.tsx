import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, QrCode, ShieldCheck } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import {
  pairedDevices,
  renewalDue,
  revokeDevice,
  revokeTabletSessions,
  serverInfo,
  tabletUrl,
  type PairedDevice,
  type TabletStatus,
} from '../services/serverSync'
import { PairingCode } from './SyncGate'
import { AppVersion, WallpanelApp } from './WallpanelApp'
import { TabletCharging } from './TabletCharging'
import type { HAEntityState } from '../types/ha'

const QR = lazy(() => import('qrcode.react').then((module) => ({ default: module.QRCodeSVG })))

type Ready = Extract<TabletStatus, { state: 'ready' }>

function CertificateWizard({ tablet }: { tablet: Ready }) {
  const { t } = useLanguage()
  const { local } = tablet
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(local ? 0 : 2)
  const [device, setDevice] = useState<'android' | 'apple' | 'other'>('android')
  const labels = [t.tls.download, t.tls.install, t.tls.open]

  return (
    <div className="pt-2 border-t border-slate-800 space-y-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left rounded-lg bg-slate-950/70 hover:bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <QrCode className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{local ? t.tls.certWizardToggle : t.tls.qrToggle}</span>
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
      </button>

      {open && (
        <div className="space-y-3 rounded-xl bg-slate-950/60 border border-slate-800/90 p-3">
          {local && (
            <div className="flex gap-1">
              {labels.map((label, index) => (
                <button
                  key={index}
                  type="button"
                  aria-current={step === index ? 'step' : undefined}
                  onClick={() => setStep(index)}
                  className={
                    'grow rounded-lg py-1.5 text-[11px] font-semibold transition cursor-pointer ' +
                    (step === index
                      ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200')
                  }
                >
                  {index + 1}. {label}
                </button>
              ))}
            </div>
          )}

          {local && step === 0 && (
            <div className="space-y-2.5">
              <p className="text-slate-300">{t.tls.prepare}</p>
              <a
                className="inline-block rounded-lg bg-cyan-300 hover:bg-cyan-200 text-slate-950 px-3 py-2 font-semibold transition"
                href="./api/tablet-ca"
                download="yggdrasil-home-ca.cer"
              >
                {t.tls.getRoot}
              </a>
              <p className="text-amber-200/90 text-[11px]">{t.tls.verify}</p>
              <code className="block break-all bg-slate-950 border border-slate-800 rounded-lg p-2 text-[11px] select-all">
                SHA-256 {local.fingerprint}
              </code>
            </div>
          )}

          {local && step === 1 && (
            <div className="space-y-2.5">
              <select
                className="bg-slate-900 border border-slate-700 rounded-lg p-2 w-full text-slate-100"
                aria-label={t.tls.device}
                value={device}
                onChange={(event) => setDevice(event.target.value as typeof device)}
              >
                <option value="android">Android</option>
                <option value="apple">iPadOS / iOS</option>
                <option value="other">{t.tls.otherDevice}</option>
              </select>
              <p className="text-slate-200">{t.tls[device]}</p>
              <p className="text-amber-200/90 text-[11px]">{t.tls.trust}</p>
            </div>
          )}

          {step < 2 ? (
            <button
              type="button"
              className="text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
              onClick={() => setStep(step + 1)}
            >
              {t.tls.next} →
            </button>
          ) : (
            <div className="space-y-2.5 text-center">
              <p className="text-slate-300 text-left">{t.tls.scan}</p>
              <Suspense fallback={<p>{t.tls.open}</p>}>
                <QR
                  value={tabletUrl(tablet)}
                  size={180}
                  level="M"
                  marginSize={4}
                  title={t.tls.scan}
                  className="mx-auto rounded-lg max-w-full h-auto"
                />
              </Suspense>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function PairedDevices({ states }: { states: Record<string, HAEntityState> }) {
  const { t, locale } = useLanguage()
  const [devices, setDevices] = useState<PairedDevice[] | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setDevices(await pairedDevices())
      setUnreadable(false)
    } catch {
      setUnreadable(true)
    }
  }, [])

  // Shows a tablet soon after it has used the code.
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 10000)
    return () => clearInterval(timer)
  }, [refresh])

  const revoke = async (id: string) => {
    setConfirming(null)
    setFailed(false)
    try {
      await revokeDevice(id)
    } catch {
      setFailed(true)
    }
    await refresh()
  }

  return (
    <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
      <h4 className="text-[11px] font-semibold text-slate-200">{t.tls.devices}</h4>
      {unreadable && <p className="text-[11px] text-amber-300">{t.tls.devicesUnreadable}</p>}
      {!unreadable && devices?.length === 0 && <p className="text-[11px] text-slate-400">{t.tls.devicesNone}</p>}
      {!unreadable && devices && devices.length > 0 && (
        <ul className="space-y-1">
          {devices.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="text-slate-100 font-medium break-words">{device.name}</div>
                <div className="text-[11px] text-slate-400">
                  {device.connected ? (
                    <span className="text-emerald-300">{t.tls.deviceConnected}</span>
                  ) : (
                    t.tls.deviceSeen + ' ' + new Date(device.seenAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
                  )}
                  {' · ' + t.tls.devicePaired + ' ' + new Date(device.createdAt).toLocaleDateString(locale)}
                </div>
                <AppVersion device={device} release={serverInfo()?.wallpanel} changed={() => void refresh()} />
                <TabletCharging device={device} states={states} changed={() => void refresh()} />
              </div>
              {confirming === device.id ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void revoke(device.id)}
                    className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    {t.tls.deviceRevokeConfirm}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(null)}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-200 cursor-pointer"
                  >
                    {t.tls.revokeCancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={t.tls.deviceRevoke + ': ' + device.name}
                  onClick={() => setConfirming(device.id)}
                  className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 cursor-pointer"
                >
                  {t.tls.deviceRevoke}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {failed && <p role="alert" className="text-[11px] text-amber-300">{t.tls.deviceRevokeFailed}</p>}
    </div>
  )
}

function RevokeTablets() {
  const { t } = useLanguage()
  const [state, setState] = useState<'idle' | 'confirm' | 'busy' | 'done' | 'failed'>('idle')
  const revoke = async () => {
    setState('busy')
    try {
      await revokeTabletSessions()
      setState('done')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
      <p className="text-[11px] text-slate-400">{t.tls.revokeDesc}</p>
      <div className="flex flex-wrap items-center gap-2">
        {state === 'confirm' ? (
          <>
            <button
              type="button"
              onClick={() => void revoke()}
              className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              {t.tls.revokeConfirm}
            </button>
            <button
              type="button"
              onClick={() => setState('idle')}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-200 cursor-pointer"
            >
              {t.tls.revokeCancel}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={state === 'busy'}
            onClick={() => setState('confirm')}
            className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 cursor-pointer disabled:opacity-50"
          >
            {t.tls.revokeAll}
          </button>
        )}
        {state === 'done' && <span className="text-[11px] text-emerald-300">{t.tls.revokeDone}</span>}
        {state === 'failed' && <span className="text-[11px] text-amber-300">{t.tls.revokeFailed}</span>}
      </div>
    </div>
  )
}

export function TabletSetup({ tablet, canPair, states }: {
  tablet: TabletStatus
  canPair?: boolean
  states: Record<string, HAEntityState>
}) {
  const { t, locale } = useLanguage()
  const app = serverInfo()?.wallpanel
  return (
    <section className="rounded-xl bg-slate-900 border border-slate-700 p-3.5 text-xs leading-relaxed space-y-3">
      <div className="space-y-1">
        <h3 className="font-semibold text-slate-100 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{t.tls.title}</span>
        </h3>
        <p className="text-[11px] text-slate-400">{t.tls.whyHttps}</p>
      </div>

      {serverInfo()?.canEdit === false && (
        <p className="rounded-lg bg-slate-950/75 border border-slate-700 px-2.5 py-2 text-[11px] text-slate-300">
          {t.tls.readOnly}
        </p>
      )}

      {canPair && location.protocol !== 'https:' && (
        <p className="rounded-lg bg-amber-950/35 border border-amber-500/30 px-2.5 py-2 text-[11px] text-amber-200">
          {t.tls.ingress}
        </p>
      )}

      {tablet.state === 'ready' ? (
        <>
          {/* Quick access link + always-visible pairing code button */}
          <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-emerald-300 font-medium">
                {tablet.local ? t.tls.automatic : t.tls.external}
              </span>
              <a
                href={tabletUrl(tablet)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 underline break-all font-mono text-[11px]"
              >
                <span>{tabletUrl(tablet)}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </div>

            {tablet.local?.alternative && (
              <p className="text-[11px] text-slate-400">
                {t.tls.alternative}{' '}
                <span className="font-mono break-all select-all">{tabletUrl(tablet, tablet.local.alternative)}</span>
              </p>
            )}

            {canPair && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <p className="text-[11px] text-slate-300">{t.tls.quickPairDesc}</p>
                <PairingCode />
              </div>
            )}

            {canPair && <PairedDevices states={states} />}
            {canPair && <RevokeTablets />}

            <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5 pt-1 border-t border-slate-800/60">
              <span className={renewalDue(tablet) ? 'text-amber-300' : ''}>
                {t.tls.until} {new Date(tablet.expiresAt).toLocaleDateString(locale)}
                {renewalDue(tablet) && ' · ' + t.tls.renew}
              </span>
              {tablet.local && (
                <span>
                  {t.tls.rootUntil} {new Date(tablet.local.expiresAt).toLocaleDateString(locale)}
                </span>
              )}
            </div>
            {tablet.local?.retry && <p className="text-amber-300 text-[11px]">{t.tls.retry}</p>}
          </div>

          {canPair && app && <WallpanelApp release={app} local={Boolean(tablet.local)} secure={location.protocol === 'https:'} />}
          {canPair && <CertificateWizard key={tablet.local?.fingerprint ?? 'external'} tablet={tablet} />}
        </>
      ) : (
        <p className="text-amber-300">{t.tls[tablet.state]}</p>
      )}
    </section>
  )
}
