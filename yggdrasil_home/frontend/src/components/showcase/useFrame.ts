import { useEffect, useRef, type RefObject } from 'react'

type Frame = (seconds: number, delta: number) => void
interface Subscriber { draw: Frame; interval: number; last: number }

// One loop for every animated card. Wall panels have slow graphics, so work is capped and
// the frame rate drops when drawing takes too much of the time.
const subscribers = new Set<Subscriber>()
let handle = 0
let cost = 0

function loop(now: number) {
  handle = subscribers.size ? requestAnimationFrame(loop) : 0
  const slow = cost > 14 ? 2.5 : cost > 8 ? 1.6 : 1
  const started = performance.now()
  let drew = false
  for (const item of subscribers) {
    const delta = now - item.last
    if (delta < item.interval * slow - 2) continue
    item.last = now
    item.draw(now / 1000, Math.min(0.1, delta / 1000))
    drew = true
  }
  if (drew) cost += (performance.now() - started - cost) * 0.05
}

export const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Calls draw while the element is on screen. With reduced motion it draws once per render instead. */
export function useFrame(ref: RefObject<Element | null>, draw: Frame, active = true, fps = 30) {
  const latest = useRef(draw)
  useEffect(() => {
    latest.current = draw
    if (prefersStill()) draw(20, 10)
  })

  useEffect(() => {
    const element = ref.current
    if (!element || !active || prefersStill()) return
    const item: Subscriber = { draw: (seconds, delta) => latest.current(seconds, delta), interval: 1000 / fps, last: 0 }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        subscribers.add(item)
        if (!handle) handle = requestAnimationFrame(loop)
      } else subscribers.delete(item)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      subscribers.delete(item)
    }
  }, [ref, active, fps])
}
