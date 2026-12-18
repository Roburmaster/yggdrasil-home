import { useEffect, useState, type ReactNode } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { issueCode, pair, shared, startSync } from '../services/serverSync'

export function PairingCode() {
  const { t } = useLanguage()
  const [code, setCode] = useState('')
  useEffect(() => {
    if (!code) return
    const timer = setTimeout(() => setCode(''), 300000)
    return () => clearTimeout(timer)
  }, [code])
  return <div className="text-xs">
    <button type="button" className="text-cyan-300 underline cursor-pointer"
      onClick={() => void issueCode().then(setCode).catch(() => setCode(t.sync.unavailable))}>
      {t.sync.issue}
    </button>
    {code && <p className="mt-2 text-lg tracking-wide" aria-live="polite">{code}</p>}
  </div>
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
  const [invalid, setInvalid] = useState(false)
  useEffect(() => {
    const report = (e: Event) => setProblem(current =>
      current === 'pair' ? current : (e as CustomEvent).detail
    )
    window.addEventListener('sync-error', report)
    void startSync().then(error => error ? setProblem(error) : setReady(true))
    return () => window.removeEventListener('sync-error', report)
  }, [])
  return <>
    {ready && children}
    {problem && <div role="alert" className="fixed z-[1000] bottom-4 inset-x-4 mx-auto max-w-lg bg-slate-900 text-white rounded-xl border border-amber-400 p-5 shadow-xl text-sm">
      <strong>Yggdrasil Home</strong>
      <p className="my-3">{t.sync[problem]}</p>
      {ready && <button className="underline mr-4 mb-2" onClick={download}>{t.sync.download}</button>}
      {problem === 'pair' ? <form onSubmit={e => {
        e.preventDefault()
        void pair(String(new FormData(e.currentTarget).get('code')).trim()).catch(() => setInvalid(true))
      }}>
        <input required inputMode="numeric" pattern="\s*[0-9]{10}\s*" name="code" autoComplete="one-time-code"
          onChange={() => setInvalid(false)}
          className="bg-slate-950 p-2 rounded mr-3 w-36" aria-label={t.sync.code} placeholder={t.sync.code}/>
        <button className="text-cyan-300">{t.sync.connect}</button>
        {invalid && <p className="mt-2 text-amber-300">{t.sync.invalid}</p>}
      </form> : <button className="text-cyan-300" onClick={() => location.reload()}>{t.sync.reload}</button>}
    </div>}
  </>
}
