import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { saveShared, serverInfo, shared } from '../services/serverSync'
import {
  DEFAULT_THEME,
  hexToRgbTuple,
  normalizeThemeConfig,
  type ThemeConfig,
} from './themeConfig'

export const DEVICE_THEME_STORAGE_KEY = 'yggdrasil_theme_device_v1'

interface ThemeContextValue {
  /** Effective theme currently applied to this device (live preview > device override > shared theme). */
  theme: ThemeConfig
  /** Saved theme without active modal preview (device override > shared theme). */
  savedTheme: ThemeConfig
  /** Shared household default theme synced via /api/storage. */
  sharedTheme: ThemeConfig
  /** Local per-device override, or null when following the shared theme. */
  deviceOverride: ThemeConfig | null
  /** Whether this client can save the shared household theme on the server. */
  canEditShared: boolean
  /** Temporarily preview an unsaved theme across both CSS tokens and React components. */
  setPreviewTheme: (next: ThemeConfig | null) => void
  /** Save as shared household theme (and optionally clear local override so it takes effect here). */
  saveSharedTheme: (next: ThemeConfig) => void
  /** Save as a local override on this device only (works even on read-only wall tablets). */
  saveDeviceTheme: (next: ThemeConfig) => void
  /** Remove local device override and follow the shared household theme again. */
  clearDeviceOverride: () => void
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  savedTheme: DEFAULT_THEME,
  sharedTheme: DEFAULT_THEME,
  deviceOverride: null,
  canEditShared: true,
  setPreviewTheme: () => {},
  saveSharedTheme: () => {},
  saveDeviceTheme: () => {},
  clearDeviceOverride: () => {},
})

function loadDeviceOverride(): ThemeConfig | null {
  try {
    const raw = localStorage.getItem(DEVICE_THEME_STORAGE_KEY)
    if (!raw) return null
    return normalizeThemeConfig(JSON.parse(raw))
  } catch {
    return null
  }
}

export function applyThemeToDocument(theme: ThemeConfig) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.yggPreset = theme.preset
  root.dataset.yggSurface = theme.surface
  root.dataset.yggBackdrop = theme.backdrop
  root.dataset.yggPalette = theme.palette
  root.dataset.yggTypography = theme.typography
  root.dataset.yggMeter = theme.meterStyle
  root.dataset.yggTint = String(theme.palette !== 'standard' || Boolean(theme.accentHex))

  const rgb = theme.accentHex ? hexToRgbTuple(theme.accentHex) : null
  if (theme.accentHex && rgb) {
    root.style.setProperty('--ygg-custom-accent', theme.accentHex)
    root.style.setProperty('--ygg-custom-accent-rgb', rgb)
    root.dataset.yggCustomAccent = 'true'
  } else {
    root.style.removeProperty('--ygg-custom-accent')
    root.style.removeProperty('--ygg-custom-accent-rgb')
    delete root.dataset.yggCustomAccent
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [sharedTheme, setSharedTheme] = useState<ThemeConfig>(() => normalizeThemeConfig(shared.theme))
  const [deviceOverride, setDeviceOverride] = useState<ThemeConfig | null>(() => loadDeviceOverride())
  const [previewTheme, setPreviewTheme] = useState<ThemeConfig | null>(null)

  const info = serverInfo()
  const canEditShared = info?.canEdit !== false
  const savedTheme = deviceOverride ?? sharedTheme
  const theme = previewTheme ?? savedTheme

  useEffect(() => {
    applyThemeToDocument(theme)
  }, [theme])

  const saveSharedTheme = useCallback(
    (raw: ThemeConfig) => {
      const next = normalizeThemeConfig(raw)
      setPreviewTheme(null)
      setSharedTheme(next)
      setDeviceOverride(null)
      try {
        localStorage.removeItem(DEVICE_THEME_STORAGE_KEY)
      } catch {
        // ignore storage errors
      }
      if (canEditShared) {
        saveShared('theme', next)
      }
    },
    [canEditShared]
  )

  const saveDeviceTheme = useCallback((raw: ThemeConfig) => {
    const next = normalizeThemeConfig(raw)
    setPreviewTheme(null)
    setDeviceOverride(next)
    try {
      localStorage.setItem(DEVICE_THEME_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // ignore storage errors
    }
  }, [])

  const clearDeviceOverride = useCallback(() => {
    setPreviewTheme(null)
    setDeviceOverride(null)
    try {
      localStorage.removeItem(DEVICE_THEME_STORAGE_KEY)
    } catch {
      // ignore storage errors
    }
  }, [])

  return (
    <ThemeContext.Provider
      value={{
        theme,
        savedTheme,
        sharedTheme,
        deviceOverride,
        canEditShared,
        setPreviewTheme,
        saveSharedTheme,
        saveDeviceTheme,
        clearDeviceOverride,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeContext)
}
