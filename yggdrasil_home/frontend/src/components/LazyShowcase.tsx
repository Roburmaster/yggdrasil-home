import { lazy, Suspense } from 'react'

const ShowcaseCard = lazy(() => import('./showcase'))

/** Showcase cards are loaded only when they are used. */
export function LazyShowcase(props: React.ComponentProps<typeof ShowcaseCard>) {
  return (
    <Suspense fallback={<div className="glass-card rounded-2xl flex-1 min-h-72" />}>
      <ShowcaseCard {...props} />
    </Suspense>
  )
}
