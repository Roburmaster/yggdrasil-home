import { isValidGraphId } from './vanaheimStorage.mjs'

export const VANAHEIM_HA_PREFIX = 'vanaheim_'
const ALLOWED_MODES = new Set(['single', 'restart', 'queued', 'parallel'])
const MAX_DEPLOY_BYTES = 512 * 1024

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function haAutomationIdForGraph(graphId) {
  if (!isValidGraphId(graphId)) return null
  return `${VANAHEIM_HA_PREFIX}${graphId}`
}

/**
 * Validates and sanitizes an automation config object for HA Core deployment.
 * Forces `id = "vanaheim_<graphId>"` so Vanaheim can NEVER overwrite non-Vanaheim HA automations.
 */
export function buildHaDeployPayload(graphId, rawConfig) {
  const automationId = haAutomationIdForGraph(graphId)
  if (!automationId) return { ok: false, status: 400, error: 'Invalid graph id' }
  if (!isPlainObject(rawConfig)) return { ok: false, status: 400, error: 'Invalid automation config' }

  const alias = typeof rawConfig.alias === 'string' ? rawConfig.alias.trim() : ''
  if (!alias || alias.length > 200) {
    return { ok: false, status: 400, error: 'Automation alias is required' }
  }

  const triggers = Array.isArray(rawConfig.triggers)
    ? rawConfig.triggers
    : Array.isArray(rawConfig.trigger)
      ? rawConfig.trigger
      : null
  const actions = Array.isArray(rawConfig.actions)
    ? rawConfig.actions
    : Array.isArray(rawConfig.action)
      ? rawConfig.action
      : null
  const conditions = Array.isArray(rawConfig.conditions)
    ? rawConfig.conditions
    : Array.isArray(rawConfig.condition)
      ? rawConfig.condition
      : []

  if (!triggers || triggers.length === 0) {
    return { ok: false, status: 400, error: 'At least one trigger is required' }
  }
  if (!actions || actions.length === 0) {
    return { ok: false, status: 400, error: 'At least one action is required' }
  }

  const mode = typeof rawConfig.mode === 'string' && ALLOWED_MODES.has(rawConfig.mode)
    ? rawConfig.mode
    : 'single'

  const payload = {
    id: automationId,
    alias,
    description: typeof rawConfig.description === 'string' ? rawConfig.description.trim() : '',
    triggers,
    conditions,
    actions,
    mode,
  }

  if (isPlainObject(rawConfig.variables) && Object.keys(rawConfig.variables).length > 0) {
    payload.variables = rawConfig.variables
  }
  if ((mode === 'queued' || mode === 'parallel') && Number.isInteger(rawConfig.max) && rawConfig.max >= 1 && rawConfig.max <= 100) {
    payload.max = rawConfig.max
  }

  const serialized = JSON.stringify(payload)
  if (Buffer.byteLength(serialized, 'utf8') > MAX_DEPLOY_BYTES) {
    return { ok: false, status: 413, error: 'Compiled automation payload too large' }
  }

  return { ok: true, automationId, payload, serialized }
}

export function createVanaheimDeployer({ getUpstreamConfig, fetchImpl = globalThis.fetch }) {
  function resolveEndpoint(graphId) {
    const automationId = haAutomationIdForGraph(graphId)
    if (!automationId) return { ok: false, status: 400, code: 'INVALID_GRAPH_ID' }
    const upstream = getUpstreamConfig()
    if (!upstream?.restBaseUrl || !upstream?.token) {
      return { ok: false, status: 503, code: 'NO_HA_UPSTREAM' }
    }
    const base = upstream.restBaseUrl.replace(/\/+$/, '')
    return {
      ok: true,
      automationId,
      url: `${base}/config/automation/config/${encodeURIComponent(automationId)}`,
      token: upstream.token,
    }
  }

  async function getDeployed(graphId) {
    const target = resolveEndpoint(graphId)
    if (!target.ok) return target

    try {
      const res = await fetchImpl(target.url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${target.token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      })
      if (res.status === 404) {
        return { ok: true, status: 200, deployed: false, automationId: target.automationId, config: null }
      }
      if (!res.ok) {
        return { ok: false, status: 502, code: 'HA_UPSTREAM_ERROR', upstreamStatus: res.status }
      }
      const config = await res.json().catch(() => null)
      return { ok: true, status: 200, deployed: true, automationId: target.automationId, config }
    } catch {
      return { ok: false, status: 502, code: 'HA_UNREACHABLE' }
    }
  }

  async function deploy(graphId, rawConfig) {
    const target = resolveEndpoint(graphId)
    if (!target.ok) return target
    const built = buildHaDeployPayload(graphId, rawConfig)
    if (!built.ok) return { ok: false, status: built.status, code: 'INVALID_AUTOMATION', error: built.error }

    try {
      const res = await fetchImpl(target.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${target.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: built.serialized,
        signal: AbortSignal.timeout(15000),
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        let detail = ''
        try {
          const parsed = JSON.parse(text)
          if (typeof parsed?.message === 'string') detail = parsed.message.slice(0, 300)
        } catch {
          detail = text.slice(0, 200)
        }
        return {
          ok: false,
          status: res.status >= 400 && res.status < 500 ? 422 : 502,
          code: 'HA_DEPLOY_REJECTED',
          upstreamStatus: res.status,
          detail,
        }
      }
      return { ok: true, status: 200, automationId: built.automationId }
    } catch {
      return { ok: false, status: 502, code: 'HA_UNREACHABLE' }
    }
  }

  async function undeploy(graphId) {
    const target = resolveEndpoint(graphId)
    if (!target.ok) return target

    try {
      const res = await fetchImpl(target.url, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${target.token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      })
      if (res.status === 404) {
        return { ok: true, status: 200, automationId: target.automationId, existed: false }
      }
      if (!res.ok) {
        return { ok: false, status: 502, code: 'HA_UPSTREAM_ERROR', upstreamStatus: res.status }
      }
      return { ok: true, status: 200, automationId: target.automationId, existed: true }
    } catch {
      return { ok: false, status: 502, code: 'HA_UNREACHABLE' }
    }
  }

  return { getDeployed, deploy, undeploy }
}
