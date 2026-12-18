import { lazy, Suspense, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { renewalDue, tabletUrl, type TabletStatus } from '../services/serverSync'
import { PairingCode } from './SyncGate'

const QR = lazy(() => import('qrcode.react').then(module => ({ default: module.QRCodeSVG })))

type Ready = Extract<TabletStatus, { state: 'ready' }>

function SetupSteps({ tablet }: { tablet: Ready }) {
  const { t } = useLanguage()
  const { local } = tablet
  const [step, setStep] = useState(local ? 0 : 2)
  const [device, setDevice] = useState<'android' | 'apple' | 'other'>('android')
  const labels = [t.tls.download, t.tls.install, t.tls.open]
  return <div className="space-y-3 pt-2 border-t border-slate-700">
    {local && <div className="flex gap-1">
      {labels.map((label, index) => <button key={index} type="button"
        aria-current={step === index ? 'step' : undefined} onClick={() => setStep(index)}
        className={'grow rounded-lg py-2 ' + (step === index ? 'bg-cyan-400/20 text-cyan-200' : 'bg-slate-800')}>
        {index + 1}. {label}
      </button>)}
    </div>}
    {local && step === 0 && <>
      <p>{t.tls.prepare}</p>
      <a className="inline-block rounded-lg bg-cyan-300 text-slate-950 px-3 py-2 font-semibold"
        href="./api/tablet-ca" download="yggdrasil-home-ca.cer">{t.tls.getRoot}</a>
      <p className="text-amber-200">{t.tls.verify}</p>
      <code className="block break-all bg-slate-950 rounded-lg p-2 select-all">SHA-256 {local.fingerprint}</code>
    </>}
    {local && step === 1 && <>
      <select className="bg-slate-800 border border-slate-700 rounded-lg p-2 w-full"
        aria-label={t.tls.device} value={device} onChange={event => setDevice(event.target.value as typeof device)}>
        <option value="android">Android</option>
        <option value="apple">iPadOS / iOS</option>
        <option value="other">{t.tls.otherDevice}</option>
      </select>
      <p>{t.tls[device]}</p>
      <p className="text-amber-200">{t.tls.trust}</p>
    </>}
    {step < 2 ? <button type="button" className="text-cyan-300 underline"
      onClick={() => setStep(step + 1)}>{t.tls.next} →</button> : <>
      <p>{t.tls.scan}</p>
      <Suspense fallback={<p>{t.tls.open}</p>}>
        <QR value={tabletUrl(tablet)} size={180} level="M" marginSize={4} title={t.tls.scan}
          className="mx-auto rounded-lg max-w-full h-auto" />
      </Suspense>
      <PairingCode />
    </>}
  </div>
}

export function TabletSetup({ tablet, canPair }: { tablet: TabletStatus; canPair?: boolean }) {
  const { t, locale } = useLanguage()
  return <section className="rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs leading-relaxed space-y-2">
    <h3 className="font-semibold text-slate-100">{t.tls.title}</h3>
    {canPair && location.protocol !== 'https:' && <p className="text-amber-300">{t.tls.ingress}</p>}
    {tablet.state === 'ready' ? <>
      <p className="text-emerald-300">{tablet.local ? t.tls.automatic : t.tls.external}</p>
      <a href={tabletUrl(tablet)} target="_blank" rel="noopener noreferrer"
        className="block break-all text-cyan-300 underline">{tabletUrl(tablet)}</a>
      <p className={renewalDue(tablet) ? 'text-amber-300' : 'text-slate-300'}>
        {t.tls.until} {new Date(tablet.expiresAt).toLocaleDateString(locale)}
        {renewalDue(tablet) && ' · ' + t.tls.renew}
      </p>
      {tablet.local && <p>{t.tls.rootUntil} {new Date(tablet.local.expiresAt).toLocaleDateString(locale)}</p>}
      {tablet.local?.retry && <p className="text-amber-300">{t.tls.retry}</p>}
      {canPair && <SetupSteps key={tablet.local?.fingerprint ?? 'external'} tablet={tablet} />}
    </> : <p className="text-amber-300">{t.tls[tablet.state]}</p>}
  </section>
}
