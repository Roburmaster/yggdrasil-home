import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, KeyRound, ShieldCheck } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { issueCode, pair, shared, startSync } from '../services/serverSync'

export function PairingCode() {
  const { t } = useLanguage()
  const [code, setCode] = useState('')
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!code) return
    const timer = setTimeout(() => setCode(''), 300000)
    return () => clearTimeout(timer)
  }, [code])

  const generate = () => {
    setFailed(false)
    setCopied(false)
    void issueCode()
      .then((issued) => setCode(issued))
      .catch(() => {
        setCode('')
        setFailed(true)
      })
  }

  const copyCode = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="space-y-2 text-xs">
      <button
        type="button"
        onClick={generate}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 px-3.5 py-2 font-semibold text-cyan-100 transition cursor-pointer"
      >
        <KeyRound className="w-3.5 h-3.5 text-cyan-300" />
        <span>{t.sync.issue}</span>
      </button>

      {failed && <p className="text-amber-300">{t.sync.unavailable}</p>}

      {code && (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950 border border-cyan-500/40 px-3 py-2"
        >
          <div>
            <div className="text-[10px] text-slate-400">{t.sync.codeReady}</div>
            <div className="text-lg font-mono font-bold tracking-[0.18em] text-cyan-200 select-all">
              {code}
            </div>
          </div>
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? t.sync.copied : t.sync.copy}</span>
          </button>
        </div>
      )}
    </div>
  )
}

function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(shared)], { type: 'application/json' }))
  link.download = 'yggdrasil-local.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function SyncGate({ children }: { children: ReactNode }) {
  const { t } = useLanguage()
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<'pair' | 'conflict' | 'unavailable' | null>(null)
  const [failure, setFailure] = useState<'invalid' | 'notSaved' | null>(null)
  const [remember, setRemember] = useState(true)

  useEffect(() => {
    const report = (e: Event) =>
      setProblem((current) => (current === 'pair' ? current : (e as CustomEvent).detail))
    window.addEventListener('sync-error', report)
    void startSync().then((error) => (error ? setProblem(error) : setReady(true)))
    return () => window.removeEventListener('sync-error', report)
  }, [])

  const isBlockingScreen = Boolean(problem) && !ready

  return (
    <>
      {ready && children}

      {problem && isBlockingScreen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-950/95 backdrop-blur-sm">
          <div
            role="alert"
            className="w-full max-w-md rounded-2xl bg-slate-900/95 border border-slate-700/90 p-6 shadow-2xl text-sm text-slate-100 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-cyan-300" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white">Yggdrasil Home</h1>
                <p className="text-xs text-slate-400">
                  {problem === 'pair' ? t.sync.pairTitle : t.sync.unavailableTitle}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-300">{t.sync[problem]}</p>

            {problem === 'pair' ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  const name = remember ? String(form.get('name')).trim() || t.sync.nameDefault : undefined
                  void pair(String(form.get('code')).trim(), name).catch((error: Error) =>
                    setFailure(error.message === '503' ? 'notSaved' : 'invalid')
                  )
                }}
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    required
                    autoFocus
                    inputMode="numeric"
                    pattern="\s*[0-9]{10}\s*"
                    name="code"
                    autoComplete="one-time-code"
                    onChange={() => setFailure(null)}
                    className="flex-1 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 font-mono text-sm tracking-widest text-white placeholder:text-slate-500"
                    aria-label={t.sync.code}
                    placeholder={t.sync.codePlaceholder}
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold px-5 py-2.5 text-sm transition cursor-pointer"
                  >
                    {t.sync.connect}
                  </button>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400"
                  />
                  <span>{t.sync.remember}</span>
                </label>
                {remember && (
                  <input
                    name="name"
                    maxLength={40}
                    autoComplete="off"
                    defaultValue={t.sync.nameDefault}
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 text-sm text-white"
                    aria-label={t.sync.name}
                  />
                )}
                {failure && (
                  <p className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/35 rounded-lg px-3 py-2">
                    {t.sync[failure]}
                  </p>
                )}
                <p className="text-[11px] text-slate-400 leading-relaxed">{remember ? t.sync.pairHintKept : t.sync.pairHint}</p>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => location.reload()}
                className="w-full rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold py-2.5 text-sm transition cursor-pointer"
              >
                {t.sync.reload}
              </button>
            )}
          </div>
        </div>
      )}

      {problem && !isBlockingScreen && (
        <div
          role="alert"
          className="fixed z-[1000] bottom-4 inset-x-4 mx-auto max-w-lg bg-slate-900 text-white rounded-xl border border-amber-400 p-5 shadow-xl text-sm"
        >
          <strong>Yggdrasil Home</strong>
          <p className="my-3 text-xs leading-relaxed text-slate-200">{t.sync[problem]}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 cursor-pointer"
              onClick={download}
            >
              {t.sync.download}
            </button>
            <button
              type="button"
              className="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
              onClick={() => location.reload()}
            >
              {t.sync.reload}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
