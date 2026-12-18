import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { TRANSLATIONS, type Language } from './translations'

const LANG_STORAGE_KEY = 'strom_dashboard_lang_v1'

interface LanguageContextValue {
  lang: Language
  setLang: (lang: Language) => void
  t: (typeof TRANSLATIONS)[Language]
  locale: string
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

function loadLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY)
    if (saved === 'en' || saved === 'nb') return saved
  } catch {
    // ignore
  }
  return 'nb'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(loadLanguage)

  const setLang = useCallback((next: Language) => {
    setLangState(next)
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next)
    } catch {
      // ignore
    }
    document.documentElement.lang = next
  }, [])

  const value: LanguageContextValue = {
    lang,
    setLang,
    t: TRANSLATIONS[lang],
    locale: lang === 'nb' ? 'nb-NO' : 'en-GB',
  }

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider')
  return ctx
}
