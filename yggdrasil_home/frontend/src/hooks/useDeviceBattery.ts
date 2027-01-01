import { useEffect, useState } from 'react'

export interface BatteryLevel { percent: number; charging: boolean }

interface BatteryManager extends EventTarget { level: number; charging: boolean }

/** The battery of this tablet or phone. Null on computers and in browsers that do not tell. */
export function useDeviceBattery(wanted: boolean): BatteryLevel | null {
  const [level, setLevel] = useState<BatteryLevel | null>(null)
  useEffect(() => {
    const ask = (navigator as Navigator & { getBattery?: () => Promise<BatteryManager> }).getBattery
    // A computer without a battery answers that it is full, so only devices with touch are asked.
    if (!wanted || !ask || navigator.maxTouchPoints === 0) return
    let battery: BatteryManager | null = null
    let stopped = false
    const read = () => { if (battery) setLevel({ percent: Math.round(battery.level * 100), charging: battery.charging }) }
    ask.call(navigator).then(found => {
      if (stopped) return
      battery = found
      battery.addEventListener('levelchange', read)
      battery.addEventListener('chargingchange', read)
      read()
    }).catch(() => {})
    return () => {
      stopped = true
      battery?.removeEventListener('levelchange', read)
      battery?.removeEventListener('chargingchange', read)
    }
  }, [wanted])
  return wanted ? level : null
}
