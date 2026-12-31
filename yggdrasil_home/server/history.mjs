import { createHash } from 'node:crypto'
import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'

const DAY = 86400000
const HOUR = 3600000
const levels = [[10000, 30], [60000, 1827], [HOUR, 7305]]
const key = id => createHash('sha256').update(id).digest('hex').slice(0, 16)
const codes = new Set(['startup', 'connected', 'disconnected', 'gap', 'bindings', 'conflict',
  'storage_error', 'graph_saved', 'graph_deleted', 'graph_deployed', 'graph_undeployed', 'view_lock',
  'project_reset', 'project_restored', 'snapshot', 'snapshot_error',
  'backup_failed', 'backup_completed', 'recorder_error', 'tls_changed', 'energy_reset'])

// This store is independent of live dashboard writes. Never recreate a damaged database.
export async function openHistory(root, now = Date.now) {
  let db
  let failed = false
  let previous
  let lastFlush = now()
  const file = path.join(root, 'history', 'usage.sqlite')
  const pending = new Map()
  const watermarks = new Map()
  const dirtyWatermarks = new Map()
  function guard(fn) {
    if (!db) return
    try { return fn() } catch { failed = true }
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  function event(code) {
    if (!codes.has(code)) return
    guard(() => {
      const last = db.prepare('SELECT rowid AS id, at, code FROM events ORDER BY rowid DESC LIMIT 1').get()
      const at = now()
      if (last?.code === code && at - last.at < 60000) {
        db.prepare('UPDATE events SET at=?, count=count+1 WHERE rowid=?').run(at, last.id)
      } else {
        db.prepare('INSERT INTO events(at,code,count) VALUES(?,?,1)').run(at, code)
        db.exec('DELETE FROM events WHERE rowid <= (SELECT max(rowid)-10000 FROM events)')
      }
    })
  }
  function flush() {
    if (!pending.size && !dirtyWatermarks.size) return
    guard(() => {
      const upsert = db.prepare(`INSERT INTO power VALUES (?,?,?,?,?,?)
        ON CONFLICT(source,span,start) DO UPDATE SET
          wattMs=wattMs+excluded.wattMs, coverage=coverage+excluded.coverage,
          peak=max(peak,excluded.peak) WHERE coverage+excluded.coverage<=span`)
      const upsertWatermark = db.prepare(`INSERT INTO watermarks VALUES (?,?)
        ON CONFLICT(source) DO UPDATE SET lastMs=max(lastMs,excluded.lastMs)`)
      transaction(() => {
        for (const r of pending.values()) {
          upsert.run(r.source, r.span, r.start, r.wattMs, r.coverage, r.peak)
        }
        for (const [src, ms] of dirtyWatermarks.entries()) {
          upsertWatermark.run(src, ms)
        }
      })
      failed = false
      pending.clear()
      dirtyWatermarks.clear()
      lastFlush = now()
    })
    if (pending.size > 500) pending.clear()
  }
  function interrupt() {
    if (previous) event('gap')
    previous = undefined
    flush()
  }
  function sample(entity, watts, time) {
    if (!db || !entity || !Number.isFinite(watts) || watts < 0 || watts > 200000 ||
        !Number.isSafeInteger(time) || Math.abs(now() - time) > 120000) return interrupt()
    const source = key(entity)
    const prev = previous
    if (prev?.source === source && time < prev.time) return
    previous = { source, watts, time }
    if (!prev || prev.source !== source) return
    if (time - prev.time > 120000) { event('gap'); return }
    const hwm = watermarks.get(source) ?? -Infinity
    const fromTime = Math.max(prev.time, hwm)
    if (time <= fromTime) return
    for (const [span] of levels) {
      let cursor = fromTime
      while (cursor < time) {
        const start = Math.floor(cursor / span) * span
        const elapsed = Math.min(start + span, time) - cursor
        const id = [source, span, start].join(':')
        const r = pending.get(id) ?? { source, span, start, wattMs: 0, coverage: 0, peak: 0 }
        r.coverage += elapsed
        r.wattMs += elapsed * prev.watts
        r.peak = Math.max(r.peak, prev.watts)
        pending.set(id, r)
        cursor += elapsed
      }
    }
    watermarks.set(source, time)
    dirtyWatermarks.set(source, time)
    if (now() - lastFlush >= 60000 || pending.size > 200) flush()
  }

  // Keep Recorder observations separate from estimates, even for identical intervals.
  function recorder(entity, unit, rows) {
    if (!entity || !['Wh','kWh'].includes(unit) || !Array.isArray(rows)) return
    guard(() => {
      const insert = db.prepare(`INSERT INTO recorder VALUES (?,?,?)
        ON CONFLICT(source,start) DO UPDATE SET kwh=excluded.kwh WHERE kwh<>excluded.kwh`)
      const source = key(entity)
      let prev
      transaction(() => {
        for (const row of rows) {
          const start = typeof row.start === 'string' ? Date.parse(row.start)
            : row.start < 1e12 ? row.start * 1000 : row.start
          if (!Number.isSafeInteger(start) || start % HOUR || start + HOUR > now() || start < now() - 7305 * DAY) continue
          const change = Number.isFinite(row.change) ? row.change
            : prev?.start === start - HOUR && Number.isFinite(prev.sum) && Number.isFinite(row.sum)
              ? row.sum - prev.sum : NaN
          prev = { start, sum: row.sum }
          const kwh = unit === 'Wh' ? change / 1000 : change
          if (Number.isFinite(kwh) && kwh >= 0 && kwh <= 1e6) insert.run(source, start, kwh)
        }
      })
    })
  }
  function maintain() {
    guard(() => {
      const del = db.prepare('DELETE FROM power WHERE span=? AND start<?')
      transaction(() => {
        for (const [span, days] of levels) del.run(span, now() - days * DAY)
        db.prepare('DELETE FROM recorder WHERE start<?').run(now() - 7305 * DAY)
        db.prepare('DELETE FROM events WHERE at<?').run(now() - 30 * DAY)
      })
    })
  }
  try {
    const { DatabaseSync } = await import('node:sqlite')
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    db = new DatabaseSync(file)
    db.exec(`PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=DELETE;
      CREATE TABLE IF NOT EXISTS power(source TEXT,span INTEGER,start INTEGER,wattMs REAL,
        coverage INTEGER,peak REAL,PRIMARY KEY(source,span,start)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS expiry ON power(span,start);
      CREATE TABLE IF NOT EXISTS recorder(source TEXT,start INTEGER,kwh REAL,
        PRIMARY KEY(source,start)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS watermarks(source TEXT PRIMARY KEY,lastMs INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS events(at INTEGER,code TEXT,count INTEGER);`)
    for (const row of db.prepare('SELECT source,lastMs FROM watermarks').all()) {
      watermarks.set(row.source, row.lastMs)
    }
    maintain()
  } catch {
    db?.close()
    db = undefined
    failed = true
  }

  function status() {
    return guard(() => ({
      healthy: !failed, bytes: statSync(file).size,
      latest: db.prepare('SELECT max(start) AS t FROM power WHERE span=10000').get().t,
      recorder: db.prepare('SELECT max(start) AS t FROM recorder').get().t,
      events: db.prepare('SELECT at,code,count FROM events ORDER BY rowid DESC LIMIT 100').all(),
    })) ?? { healthy: false, events: [] }
  }
  function query(from, until, span, bindings) {
    if (!db) throw Error()
    if (span === 0) return db.prepare('SELECT at,code,count FROM events WHERE at>=? AND at<? ORDER BY at').all(from, until)
    const power = db.prepare(`SELECT start,source,coverage,peak,wattMs FROM power
      WHERE span=? AND start>=? AND start<? ORDER BY start LIMIT 50001`).all(span, from, until)
    if (power.length > 50000) throw Error()
    const rows = power.map(r => ({
      startMs: r.start, endMs: r.start + span, source: r.source, current: r.source === key(bindings?.totalPower ?? ''),
      method: 'integration', coverageMs: r.coverage, peakW: r.peak,
      meanW: r.wattMs / r.coverage, kwh: r.wattMs / 3.6e9,
      quality: r.coverage === span ? 'estimated' : 'partial',
    }))
    if (span === HOUR) {
      for (const r of db.prepare('SELECT * FROM recorder WHERE start>=? AND start<? ORDER BY start LIMIT 50001').all(from, until)) {
        if (rows.length >= 50000) throw Error()
        rows.push({ startMs: r.start, endMs: r.start + span, source: r.source,
          current: r.source === key(bindings?.totalEnergyKwh ?? ''), method: 'recorder',
          coverageMs: null, peakW: null, meanW: null, kwh: r.kwh, quality: 'recorded' })
      }
      rows.sort((a,b) => a.startMs - b.startMs)
    }
    return rows
  }
  return { event, sample, interrupt, recorder, maintain, status, query, flush,
    close() { flush(); db?.close(); db = undefined } }
}
