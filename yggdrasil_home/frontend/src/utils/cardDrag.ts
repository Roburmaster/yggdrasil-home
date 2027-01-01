export interface Box { id: string; left: number; top: number; width: number; height: number }
export interface DropPlace { id: string; before: boolean; /** Cards beside each other get a standing line. */ beside: boolean }

/** Where a card lands when it is let go at a point: next to the nearest card, or nowhere over its own place. */
export function dropPlace(x: number, y: number, boxes: Box[], ownId: string, gridWidth: number): DropPlace | null {
  const away = (box: Box) => Math.hypot(
    Math.max(box.left - x, 0, x - box.left - box.width),
    Math.max(box.top - y, 0, y - box.top - box.height),
  )
  const nearest = boxes.reduce<Box | null>((best, box) => (best && away(best) <= away(box) ? best : box), null)
  if (!nearest || nearest.id === ownId) return null
  const beside = nearest.width < gridWidth * 0.75
  const before = beside ? x < nearest.left + nearest.width / 2 : y < nearest.top + nearest.height / 2
  return { id: nearest.id, before, beside }
}

/** The same list with one item moved next to another. */
export function moveNextTo<T extends { id: string }>(items: T[], id: string, targetId: string, before: boolean): T[] {
  const item = items.find(other => other.id === id)
  const rest = items.filter(other => other.id !== id)
  const at = rest.findIndex(other => other.id === targetId)
  return !item || at < 0 ? items : [...rest.slice(0, at + (before ? 0 : 1)), item, ...rest.slice(at + (before ? 0 : 1))]
}
