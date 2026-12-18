import type { HAEntityState } from '../../types/ha'
import type { PinType, VanaheimNode } from '../types/graph'
import { createNodeInstance } from './registry'

export type EntityGroupId = 'climate' | 'light' | 'switch' | 'button' | 'binary_sensor' | 'sensor' | 'helper' | 'scene_script' | 'other'

export interface EntityGroupMeta {
  id: EntityGroupId
  labelNb: string
  labelEn: string
  badgeClass: string
}

export const ENTITY_GROUPS: EntityGroupMeta[] = [
  { id: 'climate', labelNb: 'Klima & Varme', labelEn: 'Climate & Heating', badgeClass: 'bg-orange-500/20 text-orange-200' },
  { id: 'light', labelNb: 'Lys', labelEn: 'Lights', badgeClass: 'bg-amber-500/20 text-amber-200' },
  { id: 'switch', labelNb: 'Brytere & Plugger', labelEn: 'Switches & Plugs', badgeClass: 'bg-cyan-500/20 text-cyan-200' },
  { id: 'button', labelNb: 'Knapper', labelEn: 'Buttons', badgeClass: 'bg-sky-500/20 text-sky-200' },
  { id: 'binary_sensor', labelNb: 'Bevegelse / Dør / Vindu', labelEn: 'Motion / Door / Window', badgeClass: 'bg-rose-500/20 text-rose-200' },
  { id: 'sensor', labelNb: 'Sensorer', labelEn: 'Sensors', badgeClass: 'bg-emerald-500/20 text-emerald-200' },
  { id: 'helper', labelNb: 'HA-hjelpere', labelEn: 'HA Helpers', badgeClass: 'bg-fuchsia-500/20 text-fuchsia-200' },
  { id: 'scene_script', labelNb: 'Scener & Skript', labelEn: 'Scenes & Scripts', badgeClass: 'bg-violet-500/20 text-violet-200' },
  { id: 'other', labelNb: 'Andre enheter', labelEn: 'Other Entities', badgeClass: 'bg-slate-500/20 text-slate-300' },
]

export interface EntityPresetAction {
  id: string
  kind: 'trigger' | 'action' | 'data' | 'wait'
  labelNb: string
  labelEn: string
  descNb: string
  descEn: string
  nodeType: string
  buildNode: (entity: HAEntityState, position: { x: number; y: number }) => VanaheimNode
  /** Preferred pin to auto-wire when spawned from a pin drag */
  preferredInPin?: string
  preferredOutPin?: string
  preferredPinType?: PinType
}

export function getEntityDomain(entityId: string): string {
  return entityId.split('.')[0] ?? 'other'
}

export function getEntityGroup(entityId: string): EntityGroupId {
  const domain = getEntityDomain(entityId)
  if (domain === 'climate') return 'climate'
  if (domain === 'light') return 'light'
  if (domain === 'switch' || domain === 'fan' || domain === 'lock' || domain === 'cover') return 'switch'
  if (domain === 'button' || domain === 'input_button') return 'button'
  if (domain === 'binary_sensor') return 'binary_sensor'
  if (domain === 'sensor') return 'sensor'
  if (
    domain === 'input_boolean' ||
    domain === 'input_number' ||
    domain === 'input_text' ||
    domain === 'input_select' ||
    domain === 'counter'
  ) {
    return 'helper'
  }
  if (domain === 'scene' || domain === 'script') return 'scene_script'
  return 'other'
}

export function getEntityFriendlyName(entity: HAEntityState): string {
  const fn = entity.attributes?.friendly_name
  return typeof fn === 'string' && fn.trim() ? fn.trim() : entity.entity_id
}

export function formatEntityLiveBadge(entity: HAEntityState): string {
  const domain = getEntityDomain(entity.entity_id)
  if (domain === 'climate') {
    const cur = entity.attributes?.current_temperature
    const target = entity.attributes?.temperature
    const parts: string[] = [entity.state]
    if (typeof cur === 'number') parts.push(`${cur}°`)
    if (typeof target === 'number') parts.push(`→${target}°`)
    return parts.join(' ')
  }
  const unit = typeof entity.attributes?.unit_of_measurement === 'string' ? entity.attributes.unit_of_measurement.trim() : ''
  return unit ? `${entity.state} ${unit}` : entity.state
}

function makePresetNode(
  type: string,
  position: { x: number; y: number },
  label: string,
  configPatch: Record<string, unknown>
): VanaheimNode {
  const node = createNodeInstance(type, position)
  node.label = label
  node.config = { ...node.config, ...configPatch }
  return node
}

export function getEntityPresets(entity: HAEntityState): EntityPresetAction[] {
  const domain = getEntityDomain(entity.entity_id)
  const name = getEntityFriendlyName(entity)
  const presets: EntityPresetAction[] = []

  if (domain === 'climate') {
    const currentTarget =
      typeof entity.attributes?.temperature === 'number' && Number.isFinite(entity.attributes.temperature)
        ? entity.attributes.temperature
        : 21
    presets.push(
      {
        id: 'climate_set_temp',
        kind: 'action',
        labelNb: `Sett temperatur (${currentTarget} °C)`,
        labelEn: `Set Temperature (${currentTarget} °C)`,
        descNb: 'Endre måltemperatur på ovn/termostat',
        descEn: 'Change target temperature on heater/thermostat',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · ${currentTarget}°C`, {
            action: 'climate.set_temperature',
            entity_id: e.entity_id,
            dataJson: JSON.stringify({ temperature: currentTarget }),
          }),
      },
      {
        id: 'climate_hvac_heat',
        kind: 'action',
        labelNb: 'Sett til Varme (heat)',
        labelEn: 'Set Mode: Heat',
        descNb: 'Slå på oppvarming (hvac_mode: heat)',
        descEn: 'Enable heating mode (hvac_mode: heat)',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Heat`, {
            action: 'climate.set_hvac_mode',
            entity_id: e.entity_id,
            dataJson: '{"hvac_mode": "heat"}',
          }),
      },
      {
        id: 'climate_hvac_off',
        kind: 'action',
        labelNb: 'Slå av varme (off)',
        labelEn: 'Turn Heating Off',
        descNb: 'Sett termostat til av (hvac_mode: off)',
        descEn: 'Turn climate entity off (hvac_mode: off)',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Off`, {
            action: 'climate.set_hvac_mode',
            entity_id: e.entity_id,
            dataJson: '{"hvac_mode": "off"}',
          }),
      },
      {
        id: 'climate_read_temp',
        kind: 'data',
        labelNb: 'Les romtemperatur (°C)',
        labelEn: 'Read Current Temperature (°C)',
        descNb: 'Hent current_temperature som tallverdi',
        descEn: 'Read current_temperature attribute as number',
        nodeType: 'data.get_state',
        preferredOutPin: 'value',
        preferredPinType: 'number',
        buildNode: (e, pos) =>
          makePresetNode('data.get_state', pos, `${name} (temp)`, {
            entity_id: e.entity_id,
            attribute: 'current_temperature',
            asNumber: true,
          }),
      }
    )
  } else if (domain === 'light') {
    presets.push(
      {
        id: 'light_on',
        kind: 'action',
        labelNb: 'Slå på lys',
        labelEn: 'Turn On Light',
        descNb: 'Kaller light.turn_on (kan justere lysstyrke %)',
        descEn: 'Calls light.turn_on (with optional brightness %)',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · On`, {
            action: 'light.turn_on',
            entity_id: e.entity_id,
            dataJson: '{"brightness_pct": 80}',
          }),
      },
      {
        id: 'light_off',
        kind: 'action',
        labelNb: 'Slå av lys',
        labelEn: 'Turn Off Light',
        descNb: 'Kaller light.turn_off',
        descEn: 'Calls light.turn_off',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Off`, {
            action: 'light.turn_off',
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      },
      {
        id: 'light_toggle',
        kind: 'action',
        labelNb: 'Veksle lys (Toggle)',
        labelEn: 'Toggle Light',
        descNb: 'Bytter mellom på og av',
        descEn: 'Toggles light on or off',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Toggle`, {
            action: 'light.toggle',
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      }
    )
  } else if (domain === 'switch' || domain === 'fan') {
    presets.push(
      {
        id: 'switch_on',
        kind: 'action',
        labelNb: 'Slå på',
        labelEn: 'Turn On',
        descNb: `Kaller ${domain}.turn_on`,
        descEn: `Calls ${domain}.turn_on`,
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · On`, {
            action: `${domain}.turn_on`,
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      },
      {
        id: 'switch_off',
        kind: 'action',
        labelNb: 'Slå av',
        labelEn: 'Turn Off',
        descNb: `Kaller ${domain}.turn_off`,
        descEn: `Calls ${domain}.turn_off`,
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Off`, {
            action: `${domain}.turn_off`,
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      },
      {
        id: 'switch_toggle',
        kind: 'action',
        labelNb: 'Veksle (Toggle)',
        labelEn: 'Toggle',
        descNb: `Kaller ${domain}.toggle`,
        descEn: `Calls ${domain}.toggle`,
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Toggle`, {
            action: `${domain}.toggle`,
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      }
    )
  } else if (domain === 'cover') {
    presets.push(
      {
        id: 'cover_open',
        kind: 'action',
        labelNb: 'Åpne',
        labelEn: 'Open Cover',
        descNb: 'Kaller cover.open_cover',
        descEn: 'Calls cover.open_cover',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Open`, {
            action: 'cover.open_cover',
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      },
      {
        id: 'cover_close',
        kind: 'action',
        labelNb: 'Lukk',
        labelEn: 'Close Cover',
        descNb: 'Kaller cover.close_cover',
        descEn: 'Calls cover.close_cover',
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `${name} · Close`, {
            action: 'cover.close_cover',
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      }
    )
  } else if (domain === 'button' || domain === 'input_button') {
    presets.push(
      {
        id: 'button_trg_press',
        kind: 'trigger',
        labelNb: 'Trigger: Når knappen trykkes',
        labelEn: 'Trigger: When Button Pressed',
        descNb: 'Utløses hver gang denne knappen trykkes i HA',
        descEn: 'Fires every time this button is pressed in HA',
        nodeType: 'trigger.state',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('trigger.state', pos, `Knapp: ${name}`, {
            entity_id: e.entity_id,
            from: '',
            to: '',
            forDuration: '',
          }),
      },
      {
        id: 'button_press_action',
        kind: 'action',
        labelNb: 'Trykk knapp (Press)',
        labelEn: 'Press Button',
        descNb: `Kaller ${domain}.press`,
        descEn: `Calls ${domain}.press`,
        nodeType: 'action.call_service',
        preferredInPin: 'exec_in',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('action.call_service', pos, `Press: ${name}`, {
            action: `${domain}.press`,
            entity_id: e.entity_id,
            dataJson: '{}',
          }),
      }
    )
  } else if (domain === 'binary_sensor') {
    presets.push(
      {
        id: 'bin_trg_on',
        kind: 'trigger',
        labelNb: 'Trigger: Når aktivert (→ on)',
        labelEn: 'Trigger: When Activated (→ on)',
        descNb: 'Starter automasjonen ved bevegelse / åpning',
        descEn: 'Starts automation on motion / open',
        nodeType: 'trigger.state',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('trigger.state', pos, `${name} → on`, {
            entity_id: e.entity_id,
            from: '',
            to: 'on',
            forDuration: '',
          }),
      },
      {
        id: 'bin_trg_off',
        kind: 'trigger',
        labelNb: 'Trigger: Når avsluttet (→ off i 2 min)',
        labelEn: 'Trigger: When Cleared (→ off for 2m)',
        descNb: 'Starter når sensoren har vært av i 2 minutter',
        descEn: 'Starts when sensor stays off for 2 minutes',
        nodeType: 'trigger.state',
        preferredOutPin: 'exec_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('trigger.state', pos, `${name} → off`, {
            entity_id: e.entity_id,
            from: '',
            to: 'off',
            forDuration: '00:02:00',
          }),
      },
      {
        id: 'bin_wait_off',
        kind: 'wait',
        labelNb: 'Vent til avsluttet (off) med timeout',
        labelEn: 'Wait Until Clear (off) with Timeout',
        descNb: 'Venter til sensor går til off (med egen timeout-gren)',
        descEn: 'Waits for sensor to turn off (with timeout branch)',
        nodeType: 'flow.wait_for_trigger',
        preferredInPin: 'exec_in',
        preferredOutPin: 'triggered_out',
        preferredPinType: 'exec',
        buildNode: (e, pos) =>
          makePresetNode('flow.wait_for_trigger', pos, `Wait: ${name} off`, {
            waitKind: 'state',
            entity_id: e.entity_id,
            to: 'off',
            forDuration: '00:02:00',
            timeout: '00:15:00',
            continueOnTimeout: true,
          }),
      }
    )
  } else if (domain === 'sensor') {
    const numVal = Number(entity.state)
    const isNumeric = entity.state.trim() !== '' && Number.isFinite(numVal)
    if (isNumeric) {
      presets.push(
        {
          id: 'sensor_above',
          kind: 'trigger',
          labelNb: `Trigger: Over verdi (nå ${entity.state})`,
          labelEn: `Trigger: Above Threshold (now ${entity.state})`,
          descNb: 'Utløses når sensoren går over en tallgrense',
          descEn: 'Fires when sensor rises above a threshold',
          nodeType: 'trigger.numeric_state',
          preferredOutPin: 'exec_out',
          preferredPinType: 'exec',
          buildNode: (e, pos) =>
            makePresetNode('trigger.numeric_state', pos, `${name} >`, {
              entity_id: e.entity_id,
              attribute: '',
              above: String(Math.round(numVal)),
              below: '',
              forDuration: '',
            }),
        },
        {
          id: 'sensor_below',
          kind: 'trigger',
          labelNb: `Trigger: Under verdi (nå ${entity.state})`,
          labelEn: `Trigger: Below Threshold (now ${entity.state})`,
          descNb: 'Utløses når sensoren går under en tallgrense',
          descEn: 'Fires when sensor drops below a threshold',
          nodeType: 'trigger.numeric_state',
          preferredOutPin: 'exec_out',
          preferredPinType: 'exec',
          buildNode: (e, pos) =>
            makePresetNode('trigger.numeric_state', pos, `${name} <`, {
              entity_id: e.entity_id,
              attribute: '',
              above: '',
              below: String(Math.round(numVal)),
              forDuration: '',
            }),
        }
      )
    }
    presets.push({
      id: 'sensor_read',
      kind: 'data',
      labelNb: isNumeric ? 'Les tallverdi' : 'Les sensorverdi',
      labelEn: isNumeric ? 'Read Numeric Value' : 'Read Sensor State',
      descNb: 'Koble videre til Sammenlign, Matematikk eller Forgrening',
      descEn: 'Wire into Compare, Math, or Branch',
      nodeType: 'data.get_state',
      preferredOutPin: 'value',
      preferredPinType: isNumeric ? 'number' : 'any',
      buildNode: (e, pos) =>
        makePresetNode('data.get_state', pos, name, {
          entity_id: e.entity_id,
          attribute: '',
          asNumber: isNumeric,
        }),
    })
  } else if (
    domain === 'input_boolean' ||
    domain === 'input_number' ||
    domain === 'input_text' ||
    domain === 'input_select' ||
    domain === 'counter'
  ) {
    presets.push({
      id: 'helper_set',
      kind: 'action',
      labelNb: 'Oppdater HA-hjelper',
      labelEn: 'Update HA Helper',
      descNb: `Endrer verdi på ${domain}`,
      descEn: `Updates value of ${domain}`,
      nodeType: 'ha.helper_set',
      preferredInPin: 'exec_in',
      preferredOutPin: 'exec_out',
      preferredPinType: 'exec',
      buildNode: (e, pos) =>
        makePresetNode('ha.helper_set', pos, `Set: ${name}`, {
          helperDomain: domain,
          entity_id: e.entity_id,
          value: domain === 'input_boolean' ? 'on' : domain === 'counter' ? 'increment' : e.state,
          continueOnError: false,
        }),
    })
  } else if (domain === 'scene' || domain === 'script') {
    presets.push({
      id: 'scene_script_run',
      kind: 'action',
      labelNb: domain === 'scene' ? 'Aktiver scene' : 'Kjør skript',
      labelEn: domain === 'scene' ? 'Activate Scene' : 'Run Script',
      descNb: `Kaller ${domain}.turn_on`,
      descEn: `Calls ${domain}.turn_on`,
      nodeType: 'action.call_service',
      preferredInPin: 'exec_in',
      preferredOutPin: 'exec_out',
      preferredPinType: 'exec',
      buildNode: (e, pos) =>
        makePresetNode('action.call_service', pos, name, {
          action: `${domain}.turn_on`,
          entity_id: e.entity_id,
          dataJson: '{}',
        }),
    })
  }

  // Always offer generic Trigger + Read State fallbacks if not already covered
  if (!presets.some((p) => p.nodeType === 'trigger.state')) {
    presets.push({
      id: 'generic_trigger_state',
      kind: 'trigger',
      labelNb: 'Trigger: Når tilstand endres',
      labelEn: 'Trigger: When State Changes',
      descNb: 'Utløses når entiteten endrer verdi',
      descEn: 'Fires when entity changes state',
      nodeType: 'trigger.state',
      preferredOutPin: 'exec_out',
      preferredPinType: 'exec',
      buildNode: (e, pos) =>
        makePresetNode('trigger.state', pos, `Trigger: ${name}`, {
          entity_id: e.entity_id,
          from: '',
          to: '',
          forDuration: '',
        }),
    })
  }

  if (!presets.some((p) => p.nodeType === 'data.get_state')) {
    presets.push({
      id: 'generic_get_state',
      kind: 'data',
      labelNb: 'Les tilstand',
      labelEn: 'Read State',
      descNb: 'Henter nåværende verdi til betingelser/logikk',
      descEn: 'Reads current state for conditions/logic',
      nodeType: 'data.get_state',
      preferredOutPin: 'value',
      preferredPinType: 'any',
      buildNode: (e, pos) =>
        makePresetNode('data.get_state', pos, name, {
          entity_id: e.entity_id,
          attribute: '',
          asNumber: false,
        }),
    })
  }

  return presets
}
