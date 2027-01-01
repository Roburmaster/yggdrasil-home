import { useEffect, useRef, useState } from 'react'

/** The size of an element in whole pixels, also when it changes. */
export function useSize<T extends HTMLElement>(first = { width: 0, height: 0 }) {
  const ref = useRef<T>(null)
  const [size, setSize] = useState(first)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height),
    }))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}
