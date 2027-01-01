import test from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openHistory } from './history.mjs'
import { createRecovery, recoverProject } from './recovery.mjs'
import { createStorage } from './storage.mjs'
import { createVanaheimStorage } from './vanaheimStorage.mjs'

const hour = 3600000
const day = 24 * hour
const initial = Date.UTC(2026,0,1)
const bindings = { totalPower: 'sensor.demo_power', totalEnergyKwh: 'sensor.demo_energy' }

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'yggdrasil-history-'))
  let time = initial
  const now = () => time
  const history = await openHistory(dir, now)
  t.after(async () => { history.close(); await rm(dir, { recursive: true, force: true }) })
  assert.equal(history.status().healthy, true)
  return { history, dir, now, advance: ms => { time += ms } }
}

test('power intervals split at boundaries, retain zero and flag outages without inventing usage', async t => {
  const { history, advance, now } = await fixture(t)
  const sample = watts => history.sample(bindings.totalPower, watts, now())
  sample(0)
  advance(60000)
  sample(3600)
  advance(75000)
  sample(500)
  advance(180000)
  sample(900)
  history.flush()
  const rows = history.query(initial,now(),60000,bindings)
  assert.deepEqual(rows.map(r => r.kwh), [0,0.06,0.015])
  assert.equal(rows[0].quality, 'estimated')
  assert.equal(rows[2].quality, 'partial')
  assert.equal(rows[2].coverageMs, 15000)
  assert.ok(history.status().events.some(e => e.code === 'gap'))
  assert.equal(history.query(initial,now(),hour,bindings)[0].peakW,3600)
})

test('restart, source isolation, corrections and retention preserve separate hourly series', async t => {
  const { history, advance, now, dir } = await fixture(t)
  for (let i = 0; i <= 60; i++) {
    history.sample(bindings.totalPower,4900,now())
    advance(60000)
  }
  history.recorder(bindings.totalEnergyKwh, 'Wh', [{ start: initial, change: 5000 }])
  history.recorder(bindings.totalEnergyKwh, 'kWh', [{ start: initial, change: 4.95 }])
  history.event('connected')
  history.event('connected')
  history.event('private text')
  history.close()
  const db = await openHistory(dir, now)
  try {
    const rows = db.query(initial,now(),hour,bindings)
    assert.deepEqual(rows.map(r => r.kwh), [4.9,4.95])
    assert.equal(rows[0].quality,'estimated')
    assert.ok(db.query(initial,now(),hour,{}).every(r => !r.current))
    assert.equal(db.status().events.length,1)
    assert.equal(db.status().events[0].count,2)
    advance(31*day)
    db.maintain()
    assert.equal(db.status().events.length,0)
    assert.equal(db.query(initial,now(),10000,bindings).length,0)
    assert.equal(db.query(initial,now(),60000,bindings).length,60)
    advance(1827*day)
    db.maintain()
    assert.equal(db.query(initial,now(),60000,bindings).length,0)
    assert.equal(db.query(initial,now(),hour,bindings).length,2)
  } finally { db.close() }
})

test('corrupt history stays untouched, independent snapshots still work', async t => {
  const { history, dir } = await fixture(t)
  history.close()
  const file = join(dir, 'history','usage.sqlite')
  await writeFile(file,'broken database content')
  const db = await openHistory(dir)
  assert.equal(db.status().healthy,false)
  db.sample(bindings.totalPower,1,Date.now())
  assert.throws(() => db.query(initial,initial+hour,hour,bindings))
  assert.equal(await readFile(file,'utf8'),'broken database content')
  const store = createStorage(join(dir,'state.json'))
  await store.write({ lang:'en', revisions:{lang:null} })
  const recovery = createRecovery(dir,store,createVanaheimStorage(join(dir,'graphs')),db)
  assert.ok(await recovery.save('daily'))
})

test('daily rotation, checksum and offline recovery with fresh revisions, no overwritten files', async t => {
  const { history, dir, now, advance } = await fixture(t)
  const storage = createStorage(join(dir,'state.json'))
  const graphs = createVanaheimStorage(join(dir,'graphs'))
  const rec = createRecovery(dir,storage,graphs,history,now)
  assert.equal(await rec.save('daily'),null)
  const saved = await storage.write({lang:'en',revisions:{lang:null}})
  const graph = { id:'sample', schemaVersion:1, name:'Sample', enabled:true, nodes:[],edges:[],
    automation:{alias:'Sample',mode:'single'},variables:[] }
  assert.ok((await graphs.write(graph.id,{ revision:null,graph })).ok)
  for (let i = 0; i < 9; i++) {
    await Promise.all([rec.run(() => rec.save('daily')),rec.run(() => rec.save('daily'))])
    advance(day)
  }
  assert.equal((await rec.list()).length,7)
  const name = await rec.save('reset')
  const copy = await rec.read(name)
  assert.equal(copy.data.graphs.length,1)
  const target = await recoverProject(copy,dir)
  const restored = await createStorage(join(target,'yggdrasil-state.json')).read()
  assert.equal(restored.lang,'en')
  assert.notEqual(restored.revisions.lang,saved.revisions.lang)
  assert.equal((await createVanaheimStorage(join(target,'vanaheim')).list()).length,1)
  copy.data.fields.lang = 'nb'
  await assert.rejects(recoverProject(copy,dir))
  assert.equal((await storage.read()).lang,'en')
  await writeFile(join(dir,'recovery',name),JSON.stringify(copy))
  await assert.rejects(rec.read(name))
  await writeFile(join(dir,'state.json'),'{')
  await assert.rejects(rec.save('reset'))
  assert.equal((await rec.list()).length,8)
})

test('persisted watermarks prevent double-counting when stale timestamps replay after restart', async t => {
  const { history, advance, now, dir } = await fixture(t)
  history.sample(bindings.totalPower, 3600, now())
  advance(30000)
  history.sample(bindings.totalPower, 3600, now())
  history.close()

  // Restart at +32s, but HA get_states replays stale last_updated at +25s followed by a fresh reading at +40s
  advance(2000)
  const reopened = await openHistory(dir, now)
  try {
    reopened.sample(bindings.totalPower, 3600, initial + 25000)
    advance(8000) // now = +40s
    reopened.sample(bindings.totalPower, 3600, initial + 40000)
    reopened.flush()
    const rows = reopened.query(initial, initial + 60000, 60000, bindings)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].coverageMs, 40000)
    assert.equal(Number(rows[0].kwh.toFixed(6)), 0.04)
  } finally {
    reopened.close()
  }
})

test('live project restore validates checksum, takes pre-restore safety snapshot, and restores fields & graphs', async t => {
  const { history, dir, now, advance } = await fixture(t)
  const storage = createStorage(join(dir, 'state.json'))
  const graphs = createVanaheimStorage(join(dir, 'graphs'))
  const rec = createRecovery(dir, storage, graphs, history, now)

  await storage.write({ lang: 'nb', bindings, revisions: { lang: null, bindings: null } })
  const g1 = {
    id: 'demo_auto',
    schemaVersion: 1,
    name: 'Demo Auto',
    enabled: true,
    nodes: [],
    edges: [],
    automation: { alias: 'Demo Auto', mode: 'single' },
    variables: [],
  }
  assert.ok((await graphs.write(g1.id, { revision: null, graph: g1 })).ok)
  const snapName = await rec.run(() => rec.save('manual'))
  assert.ok(snapName)
  const snapEnvelope = await rec.read(snapName)

  // Mutate live state after snapshot
  advance(60000)
  const current = await storage.read()
  await storage.write({ lang: 'en', revisions: { lang: current.revisions.lang } })
  await graphs.reset()
  assert.equal((await graphs.list()).length, 0)

  // Tampered envelope must be rejected with 400 and leave live state untouched
  const tampered = structuredClone(snapEnvelope)
  tampered.data.fields.lang = 'en'
  await assert.rejects(() => rec.run(() => rec.restore({ envelope: tampered })), err => err.statusCode === 400)
  assert.equal((await storage.read()).lang, 'en')

  // Restore by stored snapshot name creates pre-restore safety snapshot and restores nb + g1
  const res = await rec.run(() => rec.restore({ name: snapName }))
  assert.equal(res.ok, true)
  assert.ok(res.safetySnapshot?.startsWith('restore-'))
  assert.equal(res.restoredGraphs, 1)
  assert.equal((await storage.read()).lang, 'nb')
  assert.equal((await graphs.list()).length, 1)
  assert.ok(history.status().events.some(e => e.code === 'project_restored'))

  // Restore by uploaded JSON envelope also works
  advance(60000)
  const res2 = await rec.run(() => rec.restore({ envelope: snapEnvelope }))
  assert.equal(res2.ok, true)
  assert.equal((await storage.read()).lang, 'nb')

  // A snapshot from before the access settings existed must not widen user access.
  advance(60000)
  const narrow = { hiddenModules: ['activity'], hiddenViews: [], controls: [] }
  assert.ok((await storage.write({ userAccess: narrow, revisions: { userAccess: null } })).ok)
  await rec.run(() => rec.restore({ envelope: snapEnvelope }))
  assert.deepEqual((await storage.read()).userAccess, narrow)
  // Newer snapshots carry their own settings.
  const withAccess = await rec.run(() => rec.save('manual'))
  const { revisions } = await storage.read()
  assert.ok((await storage.write({ userAccess: { ...narrow, controls: ['light'] }, revisions: { userAccess: revisions.userAccess } })).ok)
  advance(60000)
  await rec.run(() => rec.restore({ name: withAccess }))
  assert.deepEqual((await storage.read()).userAccess, narrow)

  // The theme follows the snapshot, and stays when the snapshot has none.
  const theme = { preset: 'luxury', surface: 'luxury', backdrop: 'bronze', palette: 'luxury', typography: 'serif', meterStyle: 'classic', heaterStyle: 'luxury', accentHex: '' }
  const saveTheme = async value => {
    const { revisions } = await storage.read()
    assert.ok((await storage.write({ theme: value, revisions: { theme: revisions.theme ?? null } })).ok)
    advance(60000)
  }
  await saveTheme(theme)
  await rec.run(() => rec.restore({ envelope: snapEnvelope }))
  assert.deepEqual((await storage.read()).theme, theme)
  advance(60000)
  const withTheme = await rec.run(() => rec.save('manual'))
  await saveTheme({ ...theme, preset: 'custom', accentHex: '#22d3ee' })
  await rec.run(() => rec.restore({ name: withTheme }))
  assert.deepEqual((await storage.read()).theme, theme)
  advance(60000)

  // A snapshot from before the power limit could be chosen leaves the limit alone. Installations
  // without a choice had 5 kW.
  const older = structuredClone(snapEnvelope)
  delete older.data.fields.powerLimit
  older.sha256 = createHash('sha256').update(JSON.stringify(older.data)).digest('hex')
  const limitAfter = async powerLimit => {
    const { revisions, updatedAt, powerLimit: _, ...rest } = await storage.read()
    if (powerLimit) assert.ok((await storage.write({ powerLimit, revisions })).ok)
    else await writeFile(join(dir, 'state.json'), JSON.stringify({ ...rest, revisions, updatedAt }))
    advance(60000)
    await rec.run(() => rec.restore({ envelope: older }))
    return (await storage.read()).powerLimit
  }
  assert.deepEqual(await limitAfter({ limitKw: 10 }), { limitKw: 10 })
  assert.deepEqual(await limitAfter({ limitKw: null }), { limitKw: null })
  assert.deepEqual(await limitAfter(undefined), { limitKw: 5 })
})
