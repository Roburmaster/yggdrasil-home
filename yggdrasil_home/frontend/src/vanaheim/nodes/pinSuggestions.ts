import type { HAEntityState } from '../../types/ha'
import type { NodeCategory, PinType, VanaheimNode } from '../types/graph'
import { getEntityFriendlyName, getEntityPresets } from './entityActions'
import {
  NODE_REGISTRY,
  arePinTypesCompatible,
  createNodeInstance,
  type NodePinContext,
} from './registry'

export interface PinDropSuggestion {
  id: string
  group: 'recommended' | 'entities' | 'nodes'
  category: NodeCategory
  titleNb: string
  titleEn: string
  subtitleNb: string
  subtitleEn: string
  /** Pin on the newly spawned node that auto-connects to the dragged pin */
  connectHandleId: string
  pinType: PinType
  createNode: (position: { x: number; y: number }) => VanaheimNode
}

export interface PinDropContext {
  /** Direction of the pin the user started dragging from */
  fromDirection: 'in' | 'out'
  fromPinType: PinType
  isMacroCanvas: boolean
  pinCtx: NodePinContext
  states: Record<string, HAEntityState>
}

/**
 * Returns context-aware next/previous nodes AND user HA entity actions
 * compatible with the pin the user dragged into empty canvas space.
 */
export function getPinDropSuggestions(ctx: PinDropContext): PinDropSuggestion[] {
  const suggestions: PinDropSuggestion[] = []
  const wantDirection: 'in' | 'out' = ctx.fromDirection === 'out' ? 'in' : 'out'

  // 1. Add user's real HA entities as top contextual shortcuts!
  const allEntities = Object.values(ctx.states).sort((a, b) =>
    getEntityFriendlyName(a).localeCompare(getEntityFriendlyName(b))
  )

  if (ctx.fromPinType === 'exec' && ctx.fromDirection === 'out') {
    // Dragging forward from an exec output -> offer direct actions on user's controllable devices (climate, light, switch, helper, scene, binary_sensor wait)
    for (const entity of allEntities) {
      const presets = getEntityPresets(entity).filter((p) => p.kind === 'action' || p.kind === 'wait')
      const primary = presets[0]
      if (!primary) continue
      const name = getEntityFriendlyName(entity)
      suggestions.push({
        id: `ent_act_${entity.entity_id}_${primary.id}`,
        group: 'entities',
        category: primary.kind === 'wait' ? 'flow' : 'action',
        titleNb: `${name} · ${primary.labelNb}`,
        titleEn: `${name} · ${primary.labelEn}`,
        subtitleNb: entity.entity_id,
        subtitleEn: entity.entity_id,
        connectHandleId: 'exec_in',
        pinType: 'exec',
        createNode: (pos) => primary.buildNode(entity, pos),
      })
    }
  } else if (ctx.fromPinType === 'exec' && ctx.fromDirection === 'in' && !ctx.isMacroCanvas) {
    // Dragging backward from an exec input -> offer triggers on user's sensors/entities!
    for (const entity of allEntities) {
      const triggerPreset = getEntityPresets(entity).find((p) => p.kind === 'trigger')
      if (!triggerPreset) continue
      const name = getEntityFriendlyName(entity)
      suggestions.push({
        id: `ent_trg_${entity.entity_id}_${triggerPreset.id}`,
        group: 'entities',
        category: 'trigger',
        titleNb: `${name} · ${triggerPreset.labelNb}`,
        titleEn: `${name} · ${triggerPreset.labelEn}`,
        subtitleNb: entity.entity_id,
        subtitleEn: entity.entity_id,
        connectHandleId: 'exec_out',
        pinType: 'exec',
        createNode: (pos) => triggerPreset.buildNode(entity, pos),
      })
    }
  } else if (ctx.fromPinType !== 'exec' && ctx.fromDirection === 'in') {
    // Dragging backward from a data input (e.g. number, entity, any) -> offer reading user's sensors/entities!
    for (const entity of allEntities) {
      const dataPreset = getEntityPresets(entity).find((p) => p.kind === 'data')
      if (!dataPreset) continue
      const outPinType = dataPreset.preferredPinType ?? 'any'
      if (ctx.fromPinType === 'entity') {
        const name = getEntityFriendlyName(entity)
        suggestions.push({
          id: `ent_const_${entity.entity_id}`,
          group: 'entities',
          category: 'data',
          titleNb: `Entitet: ${name}`,
          titleEn: `Entity: ${name}`,
          subtitleNb: entity.entity_id,
          subtitleEn: entity.entity_id,
          connectHandleId: 'value',
          pinType: 'entity',
          createNode: (pos) => {
            const n = createNodeInstance('data.constant', pos)
            n.label = name
            n.config = { valueType: 'entity', value: entity.entity_id }
            return n
          },
        })
      } else if (arePinTypesCompatible(outPinType, ctx.fromPinType)) {
        const name = getEntityFriendlyName(entity)
        suggestions.push({
          id: `ent_data_${entity.entity_id}`,
          group: 'entities',
          category: 'data',
          titleNb: `Les: ${name}`,
          titleEn: `Read: ${name}`,
          subtitleNb: `${entity.entity_id} (${entity.state})`,
          subtitleEn: `${entity.entity_id} (${entity.state})`,
          connectHandleId: 'value',
          pinType: outPinType,
          createNode: (pos) => dataPreset.buildNode(entity, pos),
        })
      }
    }
  }

  // 2. Add all compatible Blueprint nodes from NODE_REGISTRY
  for (const def of NODE_REGISTRY) {
    if (def.macroOnly) continue
    if (ctx.isMacroCanvas && def.category === 'trigger') continue

    const defaultCfg = def.defaultConfig()
    const pins = def.getPins(defaultCfg, ctx.pinCtx)
    const matchingPin = pins.find((p) => {
      if (p.direction !== wantDirection) return false
      return ctx.fromDirection === 'out'
        ? arePinTypesCompatible(ctx.fromPinType, p.type)
        : arePinTypesCompatible(p.type, ctx.fromPinType)
    })
    if (!matchingPin) continue

    // Prioritize the most natural follow-up nodes into 'recommended'
    const isRecommended =
      (ctx.fromPinType === 'exec' &&
        ctx.fromDirection === 'out' &&
        [
          'action.call_service',
          'flow.branch',
          'flow.wait_until_time',
          'action.delay',
          'flow.wait_for_trigger',
          'flow.switch',
          'flow.sequence',
        ].includes(def.type)) ||
      (ctx.fromPinType === 'exec' &&
        ctx.fromDirection === 'in' &&
        [
          'trigger.schedule',
          'trigger.time',
          'trigger.virtual_button',
          'trigger.state',
          'trigger.numeric_state',
          'flow.branch',
          'flow.wait_until_time',
          'flow.wait_for_trigger',
        ].includes(def.type)) ||
      (ctx.fromPinType === 'boolean' &&
        ['flow.branch', 'data.time_condition', 'data.logic', 'data.compare'].includes(def.type)) ||
      ((ctx.fromPinType === 'number' || ctx.fromPinType === 'any') &&
        ['data.compare', 'data.math', 'var.set', 'ha.helper_set', 'flow.switch', 'data.get_state'].includes(def.type))

    suggestions.push({
      id: `node_${def.type}_${matchingPin.id}`,
      group: isRecommended ? 'recommended' : 'nodes',
      category: def.category,
      titleNb: def.titleNb,
      titleEn: def.titleEn,
      subtitleNb: def.subtitleNb,
      subtitleEn: def.subtitleEn,
      connectHandleId: matchingPin.id,
      pinType: ctx.fromPinType === 'exec' ? 'exec' : matchingPin.type,
      createNode: (pos) => createNodeInstance(def.type, pos),
    })
  }

  return suggestions
}
