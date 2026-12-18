import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Download, X, Zap } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { EFFEKTVAKT_RULES, type EntityBindings } from '../config/haEntities'
import { climate, deadline, master, preview, eligible, replay, safeId, validLoad, validPlan, type Load, type Plan, type States } from '../utils/loadPlan'
import { loadPackage } from '../utils/loadPackage'
import type { LoadHours } from './AuditPanel'

interface Props {
  open: boolean
  close: () => void
  states: States
  bindings: EntityBindings
  now: Date
  demo: boolean
  connected: boolean
  load: LoadHours
}
const field = 'block w-full min-w-0 mt-1 bg-slate-950 text-white border border-slate-700 rounded-xl p-2.5 text-sm focus:border-teal-300'
const button = 'inline-flex gap-2 items-center justify-center rounded-xl border border-slate-700 p-2.5 text-sm cursor-pointer hover:border-teal-300 disabled:opacity-40 disabled:cursor-default'
const primary = button + ' bg-teal-300 text-slate-950 font-semibold px-4'
const hint = 'text-xs leading-relaxed text-slate-300'
const warn = 'text-xs leading-relaxed text-amber-200 bg-amber-500/10 rounded-xl p-3'
const card = 'rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3'

function save(plan: Plan) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([loadPackage(plan)], { type: 'text/yaml' }))
  a.download = 'yggdrasil_load_control.yaml'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function LoadWizard({ open, close, states, bindings, now, demo, connected, load }: Props) {
  const { t, locale } = useLanguage()
  const h = t.loadControl
  const modal = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [plan, setPlan] = useState<Plan>(() => ({
    limit: EFFEKTVAKT_RULES.targetTierLimitKw, power: bindings.totalPower, energy: bindings.hourlyEnergyKwh, loads: [],
  }))
  const [sample, setSample] = useState(5.5)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Awaited<ReturnType<LoadHours>>>()
  useEffect(() => {
    if (open) modal.current?.showModal()
    else { modal.current?.close(); setConfirmed(false) }
  }, [open])
  useEffect(() => { if (body.current) body.current.scrollTop = 0 }, [step])
  if (!open) return <dialog ref={modal}/>
  const { loads, limit } = plan
  const name = (id: string) => String(states[id]?.attributes.friendly_name ?? id)
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 2 })
  const options = Object.keys(states).filter(id => safeId(id) && !loads.some(l => l.id === id))
    .sort((a,b) => Number(climate(b)) - Number(climate(a)) || name(a).localeCompare(name(b)))
  const live = connected ? preview(plan, states, now) : null
  const installed = states[master]?.state
  const devicesOK = loads.every(l => {
    const s = states[l.id]
    if (!s) return false
    if (!climate(l.id)) return ['on','off'].includes(s.state)
    const a = s.attributes
    return ['heat', 'off'].includes(s.state) && typeof a.temperature === 'number' &&
      a.temperature <= 35 && typeof a.current_temperature === 'number' &&
      Number(a.min_temp ?? 12) <= l.floor && Number(a.max_temp ?? 35) >= l.floor
  })
  const recovering = Object.entries(states).some(([id,s]) => id.startsWith('input_number.ygg_load_') && Number(s.state) > 0)
  const allowed = installed !== 'on' && !recovering && !demo && !!live && devicesOK && validPlan(plan) && confirmed
  const change = (patch: Partial<Plan>) => { setConfirmed(false); setPlan({ ...plan, ...patch }) }
  function move(from: number, to: number) {
    if (from < 0 || from >= loads.length || to < 0 || to >= loads.length) return
    const next = [...loads]
    next.splice(to, 0, ...next.splice(from, 1))
    change({ loads: next })
  }
  function update(id: string, patch: Partial<Load>) {
    change({ loads: loads.map(l => l.id === id ? { ...l, ...patch } : l) })
  }
  function meter(k: 'power' | 'energy') {
    const units = k === 'power' ? ['W','kW'] : ['Wh','kWh']
    const ids = Object.keys(states).filter(id => id.startsWith('sensor.') &&
      units.includes(String(states[id].attributes.unit_of_measurement)))
    return <label className="block">{h[k]}
      <select className={field} value={ids.includes(plan[k]) ? plan[k] : ''} onChange={e => change({ [k]: e.target.value })}>
        <option value="">{h.pick}</option>
        {ids.map(id => <option key={id} value={id}>{name(id)} · {states[id].state} {String(states[id].attributes.unit_of_measurement)} · {id}</option>)}
      </select>
    </label>
  }
  async function test() {
    setBusy(true)
    const until = new Date(now).setMinutes(0,0,0)
    try { setHistory(await load(until - 168 * 3600000, until)) }
    catch { setHistory(null) }
    finally { setBusy(false) }
  }
  const report = history && step === 2 ? replay(plan, history.rows) : null
  const example = step === 2 ? replay(plan, [{startMs: 0, endMs: 3600000, kwh: sample}]).simulated : 0
  const validLimit = limit >= 0.5 && limit <= 100
  const nextOK = step === 0 ? validLimit : loads.length > 0 && loads.every(validLoad)
  return <dialog ref={modal} aria-labelledby="load-title" onCancel={close}
    className="m-auto w-[min(42rem,96vw)] max-h-[94dvh] text-sm text-slate-100 bg-slate-950 rounded-3xl border border-slate-700 backdrop:bg-black/70">
    <div className="flex flex-col max-h-[92dvh]">
      <header className="p-4 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Zap className="text-teal-300" size={20}/><h2 id="load-title" className="font-bold text-lg flex-1">{h.title}</h2>
          <button className={button} aria-label={h.close} onClick={close}><X size={16}/></button>
        </div>
        <p className={hint}>{demo ? h.demo : h.draft}</p>
        {(installed === 'on' || installed === 'off') && <p className="text-teal-300">{installed === 'on' ? h.active : h.inactive}</p>}
        <ol className="flex gap-2 mt-4">{h.steps.map((label, i) =>
          <li key={i} aria-current={step === i ? 'step' : undefined}
            className={'flex-1 border-t-2 pt-2 text-xs ' + (i === step ? 'border-teal-300 text-teal-200' : 'border-slate-700 text-slate-400')}>{i+1}. {label}</li>)}</ol>
      </header>
      <div ref={body} className="p-4 overflow-y-auto space-y-4">
        {step === 0 && <>
          <h3 className="font-semibold text-lg">{h.intro}</h3>
          <p className={hint}>{h.explain}</p>
          <label className="block">{h.budget}<input type="number" className={field} min="0.5" max="100" step="0.1" value={limit || ''}
            onChange={e => change({limit: Number(e.target.value)})}/></label>
          <div className="flex gap-2">{[1.9,4.9,9.9,14.9].map(n =>
            <button key={n} className={button + ' aria-pressed:bg-teal-900'} aria-pressed={limit === n} onClick={() => change({limit:n})}>{fmt(n)}</button>)}</div>
          {!validLimit && <p className={warn}>{h.bounds}</p>}
          <div className={card}>{meter('power')}{meter('energy')}<p className={hint}>{h.meter}</p></div>
          {!live && <p className={warn}>{h.missing}</p>}
        </>}
        {step === 1 && <>
          <h3 className="font-semibold text-lg">{h.order}</h3>
          <p className={hint}>{h.hint}</p>
          {loads.map((l,i) => <article key={l.id} className={card} draggable
            onDragStart={e => e.dataTransfer.setData('text/plain', l.id)}
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); move(loads.findIndex(x => x.id === e.dataTransfer.getData('text/plain')), i) }}>
            <div className="flex flex-wrap items-center gap-1">
              <div className="flex-1 min-w-0 break-words"><strong>{i+1}. {name(l.id)}</strong><div className="text-xs text-slate-400 break-all">{l.id}</div></div>
              <button className={button} aria-label={h.up} disabled={!i} onClick={() => move(i,i-1)}><ArrowUp size={14}/></button>
              <button className={button} aria-label={h.down} disabled={i === loads.length-1} onClick={() => move(i,i+1)}><ArrowDown size={14}/></button>
              <button className={button} aria-label={h.remove} onClick={() => change({ loads: loads.filter(x => x !== l) })}><X size={14}/></button>
            </div>
            {climate(l.id) && l.id === bindings.primaryClimate && (() => {
              const sensor = states[bindings.primaryClimatePower]
              const unit = sensor?.attributes.unit_of_measurement
              const watts = Math.round(Number(sensor?.state) * (unit === 'kW' ? 1000 : 1))
              return (unit === 'W' || unit === 'kW') && watts >= 10 && watts <= 25000 &&
                <button className={button} onClick={() => update(l.id, { watts })}>{h.measured} · {watts} W</button>
            })()}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {(['watts','minutes','floor'] as const).map(k => k === 'floor' && !climate(l.id) ? null :
                <label key={k}>{h[k]}<input className={field} type="number" inputMode="numeric" value={l[k] || ''}
                  onChange={e => update(l.id, { [k]: Number(e.target.value) })}/></label>)}
            </div>
            {!climate(l.id) && <label className={'block ' + warn}><input type="checkbox" checked={l.approved}
              onChange={e => update(l.id, {approved: e.target.checked})}/> {h.approve}</label>}
            {!validLoad({...l, approved:true}) && <p className={warn}>{h.limits}</p>}
          </article>)}
          {loads.length < 12 && <select aria-label={h.add} className={field} value="" disabled={!options.length} onChange={e => {
            const id = e.target.value
            if (id) change({loads: [...loads, { id, watts: demo ? 1000 : 0, minutes:15, floor:16, approved:false }]})
          }}>
            <option value="">{options.length ? '+ ' + h.add : h.none}</option>
            {options.map(id => <option key={id} value={id}>{name(id)} · {id}</option>)}
          </select>}
        </>}
        {step === 2 && <>
          <div className={card}>
            {live ? <>
              <div className={hint}>{h.live}</div>
              <div className="text-2xl text-teal-200 font-bold">{fmt(live.forecast)} / {fmt(limit)} kWh</div>
              <progress className="accent-teal-400 w-full" max={limit} value={Math.min(limit, live.forecast)}/>
              {live.spent >= limit ? <p className={warn}>{h.over}</p> : <p>{h.need} · {fmt(live.required)} W</p>}
              <p className="font-semibold">{!live.required ? h.within : live.next ? h.first + ' · ' + name(live.next.id) : h.unavailable}</p>
            </> : <p className={warn}>{h.missing}</p>}
            {loads.map((l,i) => <div className="border-t border-slate-800 pt-2 break-words" key={l.id}>
              {i+1}. {name(l.id)} · {fmt(l.watts)} W · {l.minutes} min {climate(l.id) && ' · ' + l.floor + ' °C'}
              <div className={hint}>{Number(states[deadline(l.id)]?.state) > 0 ? h.paused : eligible(l, states, now) ? h.ready : h.hold}</div>
            </div>)}
            <p className={hint}>{h.rule}</p>
          </div>
          <div className={card}>
            <h3 className="font-semibold">{h.example}</h3>
            <label className="block">{h.exampleValue} · {fmt(sample)}
              <input className="block w-full accent-teal-300 my-3" type="range" min="0" max={Math.max(12, limit * 2)} step="0.1"
                value={sample} onChange={e => setSample(Number(e.target.value))}/></label>
            <p>{h.exampleAfter} · <strong>{fmt(example)}</strong></p>
            {!demo && <button className={button} disabled={busy} onClick={test}>{busy ? h.testing : h.history}</button>}
            {report?.count ? <div className="text-teal-200">
              <p>{h.hours} · {report.count}</p><p>{h.above} · {report.above}</p><p>{h.avoided} · {report.within}</p>
              {history?.estimated && <p>{h.estimated}</p>}
            </div> : history !== undefined && <p>{h.noHistory}</p>}
            <p className={hint}>{h.model}</p>
          </div>
          {!demo && <div className={card}>
            <h3 className="font-semibold">{h.install}</h3>
            <p className={hint}>{h.guide}</p><p className={warn}>{h.warning}</p>
            {(!devicesOK || !validPlan(plan)) && <p className={warn}>{h.invalid}</p>}
            {(recovering || installed === 'on') && <p className={warn}>{h.stop}</p>}
            <label className="block"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> {h.confirm}</label>
            <button disabled={!allowed} className={primary} onClick={() => { if (allowed) save(plan) }}><Download size={16}/>{h.download}</button>
          </div>}
        </>}
      </div>
      <footer className="p-4 flex justify-between border-t border-slate-800">
        <button className={button} onClick={() => step ? setStep(step-1) : close()}>{step ? h.back : h.close}</button>
        {step < 2 && <button className={primary} disabled={!nextOK} onClick={() => setStep(step+1)}>{h.next} →</button>}
        {step === 2 && <button className={button} onClick={close}>{h.close}</button>}
      </footer>
    </div>
  </dialog>
}
