import { lazy, Suspense } from 'react'
import { ArcGauge, type ArcGaugeProps } from './ArcGauge'

const CoreGauge = lazy(() => import('./showcase/CoreGauge'))

/** A round meter: the simple arc, or the living core, which is loaded only when it is used. */
export function MeterCard({ core, ...props }: ArcGaugeProps & { core: boolean }) {
  return core ? <Suspense fallback={<ArcGauge {...props} />}><CoreGauge {...props} /></Suspense> : <ArcGauge {...props} />
}
