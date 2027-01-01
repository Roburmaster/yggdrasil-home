import { useEffect, useState } from 'react'
import {
  Cloud, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSnow, CloudSun, MoonStar, Sun, Wind, type LucideIcon,
} from 'lucide-react'
import type { ForecastPoint } from '../../utils/showcase'
import { useShowcase } from './parts'

export const WEATHER_ICONS: Record<string, LucideIcon> = {
  sunny: Sun, 'clear-night': MoonStar, partlycloudy: CloudSun, cloudy: Cloud, fog: CloudFog, rainy: CloudRain, pouring: CloudRain,
  snowy: CloudSnow, 'snowy-rainy': CloudSnow, hail: CloudHail, lightning: CloudLightning, 'lightning-rainy': CloudLightning,
  windy: Wind, 'windy-variant': Wind,
}

/** `wanted` is a list of the kinds, separated by commas. */
export function useForecast(entityId: string, wanted: string) {
  const { subscribeForecast } = useShowcase()
  const [result, setResult] = useState<{ id: string; hourly: ForecastPoint[]; daily: ForecastPoint[] }>({ id: '', hourly: [], daily: [] })
  useEffect(() => {
    const stops = wanted.split(',').filter(Boolean).map(kind => subscribeForecast(entityId, kind as 'hourly' | 'daily', points =>
      setResult(old => ({ ...(old.id === entityId ? old : { hourly: [], daily: [] }), id: entityId, [kind]: points }))))
    return () => stops.forEach(stop => stop())
  }, [entityId, wanted, subscribeForecast])
  return result.id === entityId ? result : { hourly: [], daily: [] }
}
