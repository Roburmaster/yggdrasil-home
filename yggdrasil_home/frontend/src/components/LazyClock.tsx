import { lazy, Suspense } from 'react'

const ClockCard = lazy(() => import('./showcase/ClockCard'))

/** The clock is loaded only when it is used. */
export function LazyClock(props: React.ComponentProps<typeof ClockCard>) {
  return <Suspense fallback={<div className="glass-card rounded-2xl flex-1 min-h-72" />}><ClockCard {...props} /></Suspense>
}
