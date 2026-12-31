// Keeps the battery of a wall tablet between two limits with the smart plug it charges from.
// An app cannot limit charging, and an old battery that is always full and warm can swell.
//
// The tablet itself tells whether it gets power, and that is trusted more than the state of the
// plug. It is only switched when the two disagree, so a lost command is simply sent again.

export const CHARGE_FROM = 40
export const CHARGE_TO = 80
// The app reports at least every five minutes. After this long the tablet may be running empty.
export const SILENT_MS = 20 * 60_000
const ATTEMPTS = 3

const REPORT = /^(\d{1,3}); plugged=(yes|no)$/
const PLUG = /^switch\.[a-z0-9_]{1,200}$/

export const validPlug = value => typeof value === 'string' && PLUG.test(value)

export function reportedBattery(header) {
  const match = typeof header === 'string' && REPORT.exec(header)
  const percent = match && Number(match[1])
  return match && percent <= 100 ? { percent, plugged: match[2] === 'yes' } : null
}

/** Switches a plug through Home Assistant's REST API. */
export function createPlugSwitch(getUpstreamConfig, fetchImpl = fetch) {
  return async (entity, on) => {
    const upstream = getUpstreamConfig()
    if (!upstream) throw new Error('Home Assistant is not connected')
    const response = await fetchImpl(`${upstream.restBaseUrl}/services/switch/turn_${on ? 'on' : 'off'}`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${upstream.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_id: entity }),
      signal: AbortSignal.timeout(10_000),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('HTTP ' + response.status)
  }
}

export function createCharging({ devices, switchPlug, logger = console }) {
  const started = Date.now()
  const tablets = new Map()

  async function command(id, plug, on) {
    const tablet = tablets.get(id)
    if (tablet.busy) return false
    tablet.busy = true
    try {
      await switchPlug(plug, on)
      tablet.unreachable = false
      return true
    } catch (error) {
      tablet.unreachable = true
      logger.error('Tablet charging:', error.message)
      return false
    } finally {
      tablet.busy = false
    }
  }

  async function steer(id) {
    const plug = devices.plug(id)
    const tablet = tablets.get(id)
    if (!plug || !tablet?.battery || tablet.busy) return
    const { percent, plugged } = tablet.battery
    const on = percent <= CHARGE_FROM ? true : percent >= CHARGE_TO ? false : plugged
    if (on === plugged) {
      tablet.attempts = 0
      tablet.noEffect = false
      return
    }
    if (tablet.attempts >= ATTEMPTS) {
      const first = !tablet.noEffect
      tablet.noEffect = true
      if (!on) {
        // The tablet still gets power, so this plug feeds something else. Give that its power back.
        if (first || tablet.unreachable) await command(id, plug, true)
        return
      }
    }
    if (await command(id, plug, on)) tablet.attempts++
  }

  /** The tablet has told how its battery is doing. */
  function report(id, battery) {
    const known = tablets.get(id) ?? { attempts: 0 }
    tablets.set(id, Object.assign(known, { battery, at: Date.now(), rescued: false }))
    return steer(id)
  }

  /** Every minute: a tablet that has gone silent gets power, so that it does not run empty. */
  async function check() {
    await Promise.all(devices.list().filter(({ id }) => devices.plug(id)).map(async ({ id }) => {
      if (!tablets.has(id)) tablets.set(id, { attempts: 0 })
      const tablet = tablets.get(id)
      if (tablet.rescued || Date.now() - (tablet.at ?? started) < SILENT_MS) return
      tablet.rescued = await command(id, devices.plug(id), true)
    }))
  }

  /** Leaves a plug on, when it is no longer looked after here. */
  const release = plug => plug
    ? switchPlug(plug, true).catch(error => logger.error('Tablet charging:', error.message))
    : Promise.resolve()

  async function choose(id, plug) {
    const before = devices.plug(id)
    await devices.setPlug(id, plug)
    if (before && before !== plug) await release(before)
    const { battery, at } = tablets.get(id) ?? {}
    tablets.set(id, { battery, at, attempts: 0 })
    await steer(id)
  }

  function forget(id) {
    tablets.delete(id)
  }

  function info(id) {
    const tablet = tablets.get(id)
    const plug = devices.plug(id)
    return {
      ...(tablet?.battery && { battery: tablet.battery }),
      ...(plug && { charging: { plug, ...(tablet?.unreachable ? { problem: 'unreachable' } : tablet?.noEffect && { problem: 'no-effect' }) } }),
    }
  }

  const releaseAll = () => Promise.all(devices.list().map(({ id }) => release(devices.plug(id))))

  return { report, check, choose, release, releaseAll, forget, info }
}
