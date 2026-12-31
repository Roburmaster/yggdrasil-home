import { useState } from 'react'
import { ChevronDown, ChevronRight, Download, ExternalLink, TabletSmartphone } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { requestAppUpdate, type PairedDevice, type WallpanelRelease } from '../services/serverSync'

/** Download and setup of the Android wall panel app. `secure`: this page came over HTTPS. */
export function WallpanelApp({ release, local, secure }: { release: WallpanelRelease; local: boolean; secure: boolean }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const button = 'inline-flex items-center gap-1.5 rounded-lg bg-cyan-300 hover:bg-cyan-200 text-slate-950 px-3 py-2 font-semibold transition'
  return (
    <div className="pt-2 border-t border-slate-800 space-y-2.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left rounded-lg bg-slate-950/70 hover:bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <TabletSmartphone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{t.wallpanel.title}</span>
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
      </button>
      {open && (
        <div className="space-y-3 rounded-xl bg-slate-950/60 border border-slate-800/90 p-3">
          <p className="text-slate-300">{t.wallpanel.about}</p>
          {secure ? (
            <a className={button} href="./api/wallpanel/apk" download={`YggdrasilWallPanel-${release.versionName}.apk`}>
              <Download className="w-3.5 h-3.5 shrink-0" />
              {t.wallpanel.download} {release.versionName}
            </a>
          ) : (
            <>
              {/* Over plain HTTP anyone on the network could swap the file, and the checksum with it. */}
              <p className="text-amber-200/90 text-[11px]">{t.wallpanel.insecure}</p>
              <a className={button} href={release.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                {t.wallpanel.github} {release.versionName}
              </a>
            </>
          )}
          <ol className="list-decimal pl-4 space-y-1 text-slate-300">
            {t.wallpanel.steps(local).map((step) => <li key={step}>{step}</li>)}
          </ol>
          <p className="text-[11px] text-slate-400">{t.wallpanel.updates}</p>
          <code className="block break-all bg-slate-950 border border-slate-800 rounded-lg p-2 text-[11px] select-all">
            SHA-256 {release.sha256}
          </code>
        </div>
      )}
    </div>
  )
}

/** The app version on one tablet, and a way to update it from here. */
export function AppVersion({ device, release, changed }: { device: PairedDevice; release?: WallpanelRelease; changed: () => void }) {
  const { t } = useLanguage()
  const [failed, setFailed] = useState(false)
  if (!device.app) return null
  const { version, update } = device.app
  const outdated = release && isNewer(release.versionName, version)
  const ask = async () => {
    setFailed(false)
    try {
      await requestAppUpdate(device.id)
    } catch {
      setFailed(true)
    }
    changed()
  }
  return (
    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>WallPanel {version}</span>
      {release && !outdated && <span className="text-emerald-300">{t.wallpanel.newest}</span>}
      {outdated && device.updating && <span className="text-cyan-300">{t.wallpanel.waiting}</span>}
      {outdated && !device.updating && update === 'auto' && (
        <button
          type="button"
          aria-label={`${t.wallpanel.update} ${release.versionName}: ${device.name}`}
          onClick={() => void ask()}
          className="rounded-lg bg-cyan-400/20 hover:bg-cyan-400/30 border border-cyan-500/40 px-2 py-1 font-semibold text-cyan-200 cursor-pointer"
        >
          {t.wallpanel.update} {release.versionName}
        </button>
      )}
      {outdated && update === 'manual' && <span className="text-amber-300">{t.wallpanel.manual(release.versionName)}</span>}
      {outdated && update === 'failed' && <span className="text-amber-300">{t.wallpanel.failed(release.versionName)}</span>}
      {failed && <span role="alert" className="text-amber-300">{t.wallpanel.requestFailed}</span>}
    </div>
  )
}

export function isNewer(a: string, b: string) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number))
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}
