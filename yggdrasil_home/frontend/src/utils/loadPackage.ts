import { stringify } from 'yaml'
import { climate, cooldown, deadline, key, master, reserve, validPlan, type Plan } from './loadPlan'

const expr = (body: string) => '{{ ' + body + ' }}'
const state = (id: string) => "states('" + id + "')"
const num = (id: string) => '(' + state(id) + ' | float(0))'
const attr = (id: string, name: string) => "state_attr('" + id + "', '" + name + "')"
const age = (id: string, field = 'last_updated') =>
  "(as_timestamp(now()) - as_timestamp(states['" + id + "']." + field + ', 0))'
const reportedAge = (id: string) =>
  "(as_timestamp(now()) - as_timestamp(states['" + id + "'].last_reported or states['" + id + "'].last_updated, 0))"
const set = (id: string, value: string | number) =>
  ({ action: 'input_number.set_value', target: { entity_id: id }, data: { value } })
const branch = (condition: string, sequence: object[]) => ({ conditions: expr(condition), sequence })

// Only validated IDs and numbers can enter the templates. Dashboard labels never become YAML.
export function loadPackage(p: Plan) {
  if (!validPlan(p)) throw Error('Invalid load plan')
  const numbers: Record<string, object> = {}
  const urgent: object[] = []
  const normal: object[] = []
  const cuts: object[] = []
  const emergencies: string[] = []
  const enabled = "is_state('" + master + "', 'on')"
  const fresh = (id: string, units: string, maxAgeSec: number) =>
    `has_value('${id}') and is_number(${state(id)}) and ${attr(id, 'unit_of_measurement')} in ${units} and -60 <= ${reportedAge(id)} <= ${maxAgeSec}`
  const scaled = (id: string, small: string) =>
    `(${num(id)} / (1000 if ${attr(id, 'unit_of_measurement')} == '${small}' else 1))`
  const variables = {
    valid_meter: expr(`${fresh(p.power, "['W','kW']", 300)} and ${fresh(p.energy, "['Wh','kWh']", 3600)} and ${num(p.energy)} >= 0`),
    remaining: expr('(3600 - now().minute * 60 - now().second) / 3600'),
    demand: expr(`[0, ${scaled(p.power, 'W')}] | max`),
    forecast: expr(`${scaled(p.energy, 'Wh')} + demand * remaining`),
  }

  for (const l of p.loads) {
    const id = l.id
    const thermal = climate(id)
    const timer = deadline(id)
    const savedKey = 'ygg_saved_' + id.replace('.', '_')
    const saved = 'input_number.' + savedKey
    const target = { entity_id: id }
    const temp = attr(id, 'temperature')
    const room = attr(id, 'current_temperature')
    const paused = thermal
      ? `${state(id)} == 'heat' and is_number(${temp}) and (${temp} | float(-1) - ${l.floor}) | abs < 0.05`
      : `${state(id)} == 'off'`
    const validSaved = `${l.floor} < ${num(saved)} <= 35`
    const active = thermal
      ? `${state(id)} == 'heat' and is_number(${temp}) and ${l.floor} < ${temp} <= 35 and is_number(${room}) and ${room} > ${l.floor + 0.5} and (${attr(id, 'min_temp')} | float(12)) <= ${l.floor} and ${attr(id, 'hvac_action')} in [none, 'heating'] and is_number(${state(saved)})`
      : `${state(id)} == 'on'`
    numbers[key(id)] = { name: 'Yggdrasil deadline ' + id, min: 0, max: 4102444800, step: 1, mode: 'box' }
    if (thermal) numbers[savedKey] = { name: 'Yggdrasil target ' + id, min: 0, max: 35, step: 0.01, mode: 'box' }

    // A positive deadline records ownership before the command. Keep it until HA confirms
    // the device has left the paused state, including when a manual change supersedes us.
    // Guard saved target validity inside the branch condition so a corrupt/reset helper
    // releases ownership via default instead of deadlocking priority_restore.
    const pending = `${num(timer)} > 0 and has_value('${id}')` +
      (thermal ? ` and (${state(id)} != 'heat' or is_number(${temp}))` : '')
    const emergency = `(${pending} and (not (${paused}) or not ${enabled} or not valid_meter or as_timestamp(now()) >= ${num(timer)}` +
      (thermal ? ` or not is_number(${room}) or ${room} <= ${l.floor}` : '') + '))'
    emergencies.push(emergency)
    const restore = thermal
      ? [{ action: 'climate.set_temperature', target, data: { temperature: expr(num(saved)) }, continue_on_error: true }]
      : [{ action: 'switch.turn_on', target, continue_on_error: true }]
    const canRestore = thermal ? `${paused} and ${validSaved}` : paused
    urgent.push({
      if: expr(emergency),
      then: [{ choose: [branch(canRestore, restore)], default: [set(timer, 0)] }],
    })
    normal.unshift(branch(`${pending} and ${canRestore} and forecast + remaining * ${l.watts / 1000} <= ${p.limit} - ${reserve}`, restore))
    cuts.push(branch(
      `${enabled} and valid_meter and demand > 0 and forecast > ${p.limit} + 0.000000001 and is_number(${state(timer)}) and ${num(timer)} == 0 and ${age(timer, 'last_changed')} >= ${cooldown} and ${active}`,
      [
        ...(thermal ? [set(saved, expr(temp))] : []),
        set(timer, expr(`(as_timestamp(now()) | int) + ${l.minutes * 60}`)),
        ...(thermal
          ? [{ action: 'climate.set_temperature', target, data: { temperature: l.floor } }]
          : [{ action: 'switch.turn_off', target }]),
      ]
    ))
  }

  const header = [
    '# Yggdrasil Home — Home Assistant Core Smart Load Control Package',
    '# Place this file in: /config/packages/yggdrasil_load_control.yaml',
    '# Ensure configuration.yaml contains:',
    '#   homeassistant:',
    '#     packages: !include_dir_named packages',
    '# Starts OFF after every restart (input_boolean.yggdrasil_load_control).',
    '# Disable any legacy Peak Guard automations controlling the same devices first.',
    '',
  ].join('\n')

  const body = stringify({
    input_boolean: { yggdrasil_load_control: { name: 'Yggdrasil Load Control', initial: false } },
    input_number: numbers,
    automation: [{
      id: 'yggdrasil_load_control',
      alias: 'Yggdrasil Load Control',
      mode: 'single',
      triggers: [
        { trigger: 'time_pattern', minutes: '/1', seconds: 10 },
        { trigger: 'state', entity_id: master, to: 'off' },
        { trigger: 'homeassistant', event: 'start' },
      ],
      actions: [
        { variables: { ...variables, priority_restore: expr(emergencies.join(' or ')) } },
        { if: expr('priority_restore'), then: urgent, else: [{ choose: [...normal, ...cuts] }] },
      ],
    }],
  }, { lineWidth: 0 })

  return header + body
}
