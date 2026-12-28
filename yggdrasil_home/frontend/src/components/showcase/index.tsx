import type { DashboardCardConfig } from '../../types/layout'
import { cardEntityIds, suggestedTitle } from '../../utils/sensors'
import { Showcase, type ShowcaseContext } from './parts'
import { RoomCard } from './RoomCard'
import { SingleCard } from './SingleCard'

/** Entry point, loaded only when a view has such a card. */
export default function ShowcaseCard({ card, context }: { card: DashboardCardConfig; context: ShowcaseContext }) {
  const ids = cardEntityIds(card)
  const title = card.customTitle || suggestedTitle(ids, context.states, null)
  return (
    <Showcase.Provider value={context}>
      {card.entityStyle === 'room' ? <RoomCard ids={ids} title={title} /> : <SingleCard entityId={ids[0] ?? ''} title={title} />}
    </Showcase.Provider>
  )
}
