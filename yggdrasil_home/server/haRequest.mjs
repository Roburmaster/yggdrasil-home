import { WebSocket } from 'ws'

const TIMEOUT_MS = 5_000

// Sends one WebSocket command to Home Assistant Core and resolves with its result.
export function haRequest({ wsUrl, token }, type) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    const finish = (error, result) => {
      clearTimeout(timer)
      ws.terminate()
      if (error) reject(error)
      else resolve(result)
    }
    const timer = setTimeout(() => finish(new Error('Home Assistant request timed out')), TIMEOUT_MS)
    ws.on('error', finish)
    ws.on('close', () => finish(new Error('Home Assistant connection closed')))
    ws.on('message', data => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return finish(new Error('Invalid Home Assistant response'))
      }
      if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }))
      else if (msg.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type }))
      else if (msg.type === 'auth_invalid') finish(new Error('Home Assistant request not authorized'))
      else if (msg.id === 1) {
        if (msg.success) finish(null, msg.result)
        else finish(new Error('Home Assistant request rejected'))
      }
    })
  })
}
