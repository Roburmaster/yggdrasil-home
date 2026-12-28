import type { ComponentType } from 'react'
import type { ShowcaseStyle } from '../../types/layout'
import { showcaseStyleFor } from '../../utils/showcase'
import { AuraCard } from './AuraCard'
import { DialCard } from './DialCard'
import { OrbitCard } from './OrbitCard'
import { useShowcase, type ShowcaseCardProps } from './parts'
import { SkyCard } from './SkyCard'
import { StageCard } from './StageCard'
import { TurbineCard } from './TurbineCard'
import { WindowCard } from './WindowCard'

const CARDS: Record<Exclude<ShowcaseStyle, 'room'>, ComponentType<ShowcaseCardProps>> = {
  aura: AuraCard, dial: DialCard, window: WindowCard, turbine: TurbineCard, sky: SkyCard, stage: StageCard, orbit: OrbitCard,
}

/** The showcase card that fits the entity. */
export function SingleCard(props: ShowcaseCardProps) {
  const { states } = useShowcase()
  const style = showcaseStyleFor(props.entityId, states[props.entityId]) ?? 'orbit'
  const Card = CARDS[style as keyof typeof CARDS]
  return <Card key={props.entityId} {...props} />
}
