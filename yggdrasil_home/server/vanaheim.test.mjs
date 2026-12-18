import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { createVanaheimStorage, isValidGraphId } from './vanaheimStorage.mjs'
import { buildHaDeployPayload, VANAHEIM_HA_PREFIX } from './vanaheimDeploy.mjs'

function sampleGraph(id, name = 'Demo Graph') {
  return {
    schemaVersion: 1,
    id,
    name,
    description: 'Generic demo automation graph',
    enabled: true,
    automation: {
      alias: name,
      description: '',
      mode: 'single',
    },
    nodes: [
      {
        id: 'n_trigger',
        type: 'trigger.state',
        position: { x: 80, y: 120 },
        config: { entity_id: 'binary_sensor.demo_motion', to: 'on' },
      },
      {
        id: 'n_action',
        type: 'action.call_service',
        position: { x: 420, y: 120 },
        config: { action: 'light.turn_on', entity_id: 'light.demo_lamp' },
      },
    ],
    edges: [
      {
        id: 'e_1',
        source: 'n_trigger',
        sourceHandle: 'exec_out',
        target: 'n_action',
        targetHandle: 'exec_in',
        pinType: 'exec',
      },
    ],
    variables: [],
  }
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-vanaheim-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const vanaheimDir = join(dir, 'vanaheim')
  return { dir, vanaheimDir, store: createVanaheimStorage(vanaheimDir) }
}

test('graphId validation rejects path traversal and invalid characters', () => {
  assert.equal(isValidGraphId('motion_light_1'), true)
  assert.equal(isValidGraphId('a-b_c-09'), true)
  assert.equal(isValidGraphId(''), false)
  assert.equal(isValidGraphId('../secret'), false)
  assert.equal(isValidGraphId('foo/bar'), false)
  assert.equal(isValidGraphId('UPPER'), false)
  assert.equal(isValidGraphId('a'.repeat(65)), false)
})

test('per-graph revisions isolate independent graphs and reject stale writes', async t => {
  const { store } = await fixture(t)
  assert.deepEqual(await store.list(), [])

  const [a1, b1, aDup] = await Promise.all([
    store.write('graph_a', { graph: sampleGraph('graph_a', 'Alpha'), revision: null }),
    store.write('graph_b', { graph: sampleGraph('graph_b', 'Beta'), revision: null }),
    store.write('graph_a', { graph: sampleGraph('graph_a', 'Alpha Dup'), revision: null }),
  ])

  assert.equal(a1.ok, true)
  assert.equal(b1.ok, true)
  assert.equal(aDup, 409)

  // Missing revision precondition returns 428
  assert.equal(await store.write('graph_a', { graph: sampleGraph('graph_a', 'No Rev') }), 428)
  // Mismatched graph.id vs route id returns 400
  assert.equal(await store.write('graph_a', { graph: sampleGraph('graph_b', 'Wrong ID'), revision: a1.revision }), 400)

  // Updating graph_a does not conflict with graph_b
  const a2 = await store.write('graph_a', {
    graph: sampleGraph('graph_a', 'Alpha v2'),
    revision: a1.revision,
  })
  assert.equal(a2.ok, true)
  assert.notEqual(a2.revision, a1.revision)

  // Stale revision on graph_a returns 409
  assert.equal(
    await store.write('graph_a', { graph: sampleGraph('graph_a', 'Stale'), revision: a1.revision }),
    409
  )

  // Stale delete returns 409, valid delete succeeds
  assert.equal(await store.remove('graph_a', { revision: a1.revision }), 409)
  assert.equal(await store.remove('graph_a', {}), 428)
  assert.deepEqual(await store.remove('graph_a', { revision: a2.revision }), { ok: true, id: 'graph_a' })
  assert.equal(await store.read('graph_a'), null)

  const listed = await store.list()
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, 'graph_b')
  assert.equal(listed[0].revision, b1.revision)

  // Phase 2 macros payload is validated and persisted cleanly
  const withMacro = {
    ...sampleGraph('graph_b', 'Beta Macros'),
    variables: [{ name: 'target_level', type: 'number', initialValue: '50' }],
    macros: [
      {
        id: 'macro_demo',
        name: 'Demo Macro',
        inputs: [{ id: 'target_entity', labelNb: 'Entitet', labelEn: 'Entity', type: 'entity', direction: 'in' }],
        outputs: [],
        nodes: [{ id: 'm_in', type: 'macro.input', position: { x: 0, y: 0 }, config: {} }],
        edges: [],
      },
    ],
  }
  const b2 = await store.write('graph_b', { graph: withMacro, revision: b1.revision })
  assert.equal(b2.ok, true)
  const loadedB = await store.read('graph_b')
  assert.equal(loadedB.graph.macros.length, 1)
  assert.equal(loadedB.graph.macros[0].id, 'macro_demo')

  // Malformed macro rejected with 400
  assert.equal(
    await store.write('graph_b', { graph: { ...withMacro, macros: [{ bad: true }] }, revision: b2.revision }),
    400
  )
})

test('corrupt or unexpectedly deleted Vanaheim graph fails closed', async t => {
  const { store, vanaheimDir } = await fixture(t)
  const created = await store.write('graph_safe', {
    graph: sampleGraph('graph_safe', 'Safe'),
    revision: null,
  })
  assert.equal(created.ok, true)

  const graphFile = join(vanaheimDir, 'graph_safe.json')
  await writeFile(graphFile, '{corrupt')
  await assert.rejects(store.read('graph_safe'))
  await assert.rejects(store.list())
  await assert.rejects(store.write('graph_safe', { graph: sampleGraph('graph_safe', 'Overwrite'), revision: created.revision }))
  await assert.rejects(store.reset())
  assert.equal(await readFile(graphFile, 'utf8'), '{corrupt')

  // Repair file and verify recovery, then delete externally to confirm unexpected ENOENT fails closed
  const repaired = JSON.stringify({
    revision: created.revision,
    updatedAt: created.updatedAt,
    graph: sampleGraph('graph_safe', 'Repaired'),
  })
  await writeFile(graphFile, repaired)
  assert.equal((await store.read('graph_safe')).graph.name, 'Repaired')

  await rm(graphFile)
  await assert.rejects(store.read('graph_safe'), { code: 'ENOENT' })
  await assert.rejects(store.list(), { code: 'ENOENT' })
})

test('HTTP /api/vanaheim endpoints enforce auth, revisions, validation and reset', async t => {
  const { dir, vanaheimDir } = await fixture(t)

  // 1. Production mode rejects unauthenticated requests
  const prod = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: '',
      HA_TOKEN: '',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'production',
      PORT: '0',
      DATA_DIR: dir,
    },
  })
  try {
    const [msg] = await Promise.race([
      once(prod.stdout, 'data'),
      once(prod, 'exit').then(() => { throw new Error('Prod server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = 'http://127.0.0.1:' + port
    assert.equal((await fetch(base + '/api/vanaheim/graphs')).status, 401)
    assert.equal((await fetch(base + '/api/vanaheim/graphs/demo_1')).status, 401)
  } finally {
    prod.kill()
    await once(prod, 'exit')
  }

  // 2. Development mode full CRUD + conflict + reset
  const dev = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: '',
      HA_TOKEN: '',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'development',
      PORT: '0',
      DATA_DIR: dir,
    },
  })
  try {
    const [msg] = await Promise.race([
      once(dev.stdout, 'data'),
      once(dev, 'exit').then(() => { throw new Error('Dev server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = 'http://127.0.0.1:' + port

    const empty = await fetch(base + '/api/vanaheim/graphs')
    assert.equal(empty.status, 200)
    assert.equal(empty.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await empty.json(), { graphs: [] })

    // Invalid graph ID / path traversal blocked with 400
    assert.equal((await fetch(base + '/api/vanaheim/graphs/..%2Fevil')).status, 400)
    assert.equal((await fetch(base + '/api/vanaheim/graphs/BadID')).status, 400)

    // Create graph
    const put1 = await fetch(base + '/api/vanaheim/graphs/demo_flow', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ graph: sampleGraph('demo_flow', 'Demo Flow'), revision: null }),
    })
    assert.equal(put1.status, 200)
    const rev1 = (await put1.json()).revision
    assert.ok(rev1)

    // Stale conflict returns 409
    const stale = await fetch(base + '/api/vanaheim/graphs/demo_flow', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ graph: sampleGraph('demo_flow', 'Stale'), revision: null }),
    })
    assert.equal(stale.status, 409)

    // Corrupt file blocks factory reset (fail-closed 503)
    await mkdir(vanaheimDir, { recursive: true })
    await writeFile(join(vanaheimDir, 'broken.json'), '{')
    const blockedReset = await fetch(base + '/api/storage/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    })
    assert.equal(blockedReset.status, 503)

    // Remove corrupt file -> factory reset clears healthy Vanaheim graphs
    await rm(join(vanaheimDir, 'broken.json'))
    const okReset = await fetch(base + '/api/storage/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    })
    assert.equal(okReset.status, 200)
    assert.deepEqual(await (await fetch(base + '/api/vanaheim/graphs')).json(), { graphs: [] })
  } finally {
    dev.kill()
    await once(dev, 'exit')
  }
})

test('Vanaheim Phase 4 deploy enforces vanaheim_ prefix, confirm gate, pre-deploy snapshots, and HA Core CRUD', async (t) => {
  // 1. Unit-check prefix forcing & payload validation
  const built = buildHaDeployPayload('heater_schedule', {
    id: 'non_vanaheim_hijack',
    alias: 'Heater Schedule',
    triggers: [{ trigger: 'time', at: '19:30:00' }],
    actions: [{ action: 'climate.set_hvac_mode', target: { entity_id: 'climate.demo_heater' }, data: { hvac_mode: 'off' } }],
    mode: 'single',
  })
  assert.equal(built.ok, true)
  assert.equal(built.automationId, `${VANAHEIM_HA_PREFIX}heater_schedule`)
  assert.equal(built.payload.id, `${VANAHEIM_HA_PREFIX}heater_schedule`)
  assert.equal(buildHaDeployPayload('../evil', { alias: 'x', triggers: [{}], actions: [{}] }).ok, false)
  assert.equal(buildHaDeployPayload('ok_id', { alias: 'No actions', triggers: [{}], actions: [] }).ok, false)

  // 2. Mock HA Core REST server
  const haAutomations = new Map()
  const haServer = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer mock-ha-token') {
      res.writeHead(401).end()
      return
    }
    const match = /^\/api\/config\/automation\/config\/([^/]+)$/.exec(req.url ?? '')
    if (!match) {
      res.writeHead(404).end()
      return
    }
    const autoId = decodeURIComponent(match[1])
    if (req.method === 'GET') {
      if (!haAutomations.has(autoId)) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(haAutomations.get(autoId)))
      return
    }
    if (req.method === 'POST') {
      const chunks = []
      req.on('data', c => chunks.push(c))
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        haAutomations.set(autoId, body)
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: 'ok' }))
      })
      return
    }
    if (req.method === 'DELETE') {
      if (!haAutomations.has(autoId)) {
        res.writeHead(404).end()
        return
      }
      haAutomations.delete(autoId)
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: 'ok' }))
      return
    }
    res.writeHead(405).end()
  })
  await new Promise(resolve => haServer.listen(0, '127.0.0.1', resolve))
  const haPort = haServer.address().port
  t.after(() => new Promise(resolve => haServer.close(resolve)))

  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-vanaheim-deploy-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const dev = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    windowsHide: true,
    env: {
      ...process.env,
      HA_URL: `http://127.0.0.1:${haPort}`,
      HA_TOKEN: 'mock-ha-token',
      SUPERVISOR_TOKEN: '',
      NODE_ENV: 'development',
      PORT: '0',
      DATA_DIR: dir,
    },
  })
  try {
    const [msg] = await Promise.race([
      once(dev.stdout, 'data'),
      once(dev, 'exit').then(() => { throw new Error('Dev server failed to start') }),
    ])
    const port = msg.toString().match(/Listening on port (\d+)/)[1]
    const base = 'http://127.0.0.1:' + port

    const info = await (await fetch(base + '/api/info')).json()
    assert.equal(info.canDeploy, true)

    // Save graph first
    const put = await fetch(base + '/api/vanaheim/graphs/heater_test', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ graph: sampleGraph('heater_test', 'Heater Test'), revision: null }),
    })
    assert.equal(put.status, 200)

    // Initially not deployed
    const before = await (await fetch(base + '/api/vanaheim/deploy/heater_test')).json()
    assert.equal(before.ok, true)
    assert.equal(before.deployed, false)
    assert.equal(before.automationId, 'vanaheim_heater_test')

    // Reject deploy without confirm: true
    const noConfirm = await fetch(base + '/api/vanaheim/deploy/heater_test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: built.payload }),
    })
    assert.equal(noConfirm.status, 400)

    // Deploy to HA Core -> creates pre-deploy snapshot & writes ONLY vanaheim_heater_test
    const deployed = await fetch(base + '/api/vanaheim/deploy/heater_test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true, config: built.payload }),
    })
    assert.equal(deployed.status, 200)
    const deployedBody = await deployed.json()
    assert.equal(deployedBody.automationId, 'vanaheim_heater_test')
    assert.ok(haAutomations.has('vanaheim_heater_test'))
    assert.equal(haAutomations.get('vanaheim_heater_test').id, 'vanaheim_heater_test')

    // Verify GET deploy status now returns deployed: true + config
    const after = await (await fetch(base + '/api/vanaheim/deploy/heater_test')).json()
    assert.equal(after.deployed, true)
    assert.equal(after.config.alias, 'Heater Schedule')

    // Verify pre-deploy snapshot exists and is readable
    const snapsRes = await (await fetch(base + '/api/vanaheim/graphs/heater_test/snapshots')).json()
    assert.equal(snapsRes.snapshots.length, 1)
    assert.equal(snapsRes.snapshots[0].reason, 'pre_deploy')
    const snapDetail = await (await fetch(base + `/api/vanaheim/graphs/heater_test/snapshots/${snapsRes.snapshots[0].id}`)).json()
    assert.equal(snapDetail.graph.id, 'heater_test')

    // Undeploy removes vanaheim_heater_test from HA Core
    const removed = await fetch(base + '/api/vanaheim/deploy/heater_test', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    })
    assert.equal(removed.status, 200)
    assert.equal(haAutomations.has('vanaheim_heater_test'), false)
  } finally {
    dev.kill()
    await once(dev, 'exit')
  }
})
