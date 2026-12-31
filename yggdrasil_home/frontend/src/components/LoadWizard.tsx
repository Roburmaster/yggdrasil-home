import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Code2, Copy, Download, GripVertical, ShieldAlert, X, Zap } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { EntityBindings } from '../config/haEntities'
import { EARLIER_LIMIT_KW, powerGoals, usePowerGoals } from '../config/powerLimit'
import {
  climate,
  deadline,
  detectPeakGuardConflict,
  deviceIssue,
  eligible,
  master,
  preview,
  replay,
  safeId,
  suggestMeasuredWatts,
  suspiciousEnergySensor,
  validLoad,
  validPlan,
  type Load,
  type Plan,
  type States,
} from '../utils/loadPlan'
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
const button = 'inline-flex gap-2 items-center justify-center rounded-xl border border-slate-700 p-2.5 text-sm cursor-pointer hover:border-teal-300 disabled:opacity-40 disabled:cursor-default transition'
const primary = button + ' bg-teal-300 text-slate-950 font-semibold px-4 hover:bg-teal-200'
const hint = 'text-xs leading-relaxed text-slate-300'
const warn = 'text-xs leading-relaxed text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-xl p-3'
const card = 'rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3'
const WATT_PRESETS = [600, 1000, 1500, 2000, 3000] as const

function save(yamlText: string) {
  const url = URL.createObjectURL(new Blob([yamlText], { type: 'text/yaml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'yggdrasil_load_control.yaml'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export default function LoadWizard({ open, close, states, bindings, now, demo, connected, load }: Props) {
  const { t, locale } = useLanguage()
  const h = t.loadControl
  // The plan needs a limit. Without one, this is only where the person starts.
  const goals = usePowerGoals() ?? powerGoals(EARLIER_LIMIT_KW)!
  const modal = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [plan, setPlan] = useState<Plan>(() => ({
    limit: goals.targetKwh, power: bindings.totalPower, energy: bindings.hourlyEnergyKwh, loads: [],
  }))
  const [sample, setSample] = useState(5.5)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showYaml, setShowYaml] = useState(false)
  const [copied, setCopied] = useState(false)
  const [history, setHistory] = useState<Awaited<ReturnType<LoadHours>>>()
  useEffect(() => {
    if (open) modal.current?.showModal()
    else { modal.current?.close(); setConfirmed(false); setShowYaml(false); setCopied(false) }
  }, [open])
  useEffect(() => { if (body.current) body.current.scrollTop = 0 }, [step])

  const yamlPreview = useMemo(() => {
    if (step !== 2 || !validPlan(plan)) return ''
    try { return loadPackage(plan) } catch { return '' }
  }, [step, plan])

  if (!open) return <dialog ref={modal}/>
  const { loads, limit } = plan
  const name = (id: string) => String(states[id]?.attributes.friendly_name ?? id)
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 2 })
  const options = Object.keys(states).filter(id => safeId(id) && !loads.some(l => l.id === id))
    .sort((a,b) => Number(climate(b)) - Number(climate(a)) || name(a).localeCompare(name(b)))
  const live = connected ? preview(plan, states, now) : null
  const installed = states[master]?.state
  const devicesOK = loads.every(l => deviceIssue(l, states[l.id]) === null)
  const recovering = Object.entries(states).some(([id,s]) => id.startsWith('input_number.ygg_load_') && Number(s.state) > 0)
  const peakGuardConflict = !demo && detectPeakGuardConflict(plan, states, bindings)
  const energyLooksWrong = suspiciousEnergySensor(plan.energy, states[plan.energy], limit)
  const totalWatts = loads.reduce((sum, l) => sum + (Number.isFinite(l.watts) && l.watts > 0 ? l.watts : 0), 0)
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
    const preferred = k === 'power' ? bindings.totalPower : bindings.hourlyEnergyKwh
    const score = (id: string) => {
      if (id === preferred) return 100
      const hay = `${id} ${name(id)}`.toLowerCase()
      if (k === 'energy') {
        if (/(hour|denne_timen|this_hour|forbruk.*time)/.test(hay)) return 50
        if (/(total|daily|i_dag|today|lifetime|prognose|forecast)/.test(hay)) return -20
      } else {
        if (/(total.*(effekt|power)|main.*power|grid.*power|han.*(effekt|power)|meter)/.test(hay)) return 50
      }
      return 0
    }
    const ids = Object.keys(states)
      .filter(id => id.startsWith('sensor.') && units.includes(String(states[id].attributes.unit_of_measurement)))
      .sort((a, b) => score(b) - score(a) || name(a).localeCompare(name(b)))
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
  async function copyYaml() {
    if (!yamlPreview) return
    try {
      await navigator.clipboard.writeText(yamlPreview)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard unavailable
    }
  }
  const report = history && step === 2 ? replay(plan, history.rows) : null
  const example = step === 2 ? replay(plan, [{startMs: 0, endMs: 3600000, kwh: sample}]).simulated : 0
  const validLimit = limit >= 0.5 && limit <= 100
  const nextOK = step === 0 ? validLimit : loads.length > 0 && loads.every(validLoad)
  return <dialog ref={modal} aria-labelledby="load-title" onCancel={close}
    className="m-auto w-[min(44rem,96vw)] max-h-[94dvh] text-sm text-slate-100 bg-slate-950 rounded-3xl border border-slate-700 backdrop:bg-black/70">
    <div className="flex flex-col max-h-[92dvh]">
      <header className="p-4 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Zap className="text-amber-300" size={20}/><h2 id="load-title" className="font-bold text-lg flex-1">{h.title}</h2>
          <button type="button" className={button} aria-label={h.close} onClick={close}><X size={16}/></button>
        </div>
        <p className={hint}>{demo ? h.demo : h.draft}</p>
        {(installed === 'on' || installed === 'off') && <p className="text-xs font-medium text-teal-300 mt-1">{installed === 'on' ? h.active : h.inactive}</p>}
        <ol className="flex gap-2 mt-4">{h.steps.map((label, i) =>
          <li key={i} aria-current={step === i ? 'step' : undefined}
            className={'flex-1 border-t-2 pt-2 text-xs font-medium ' + (i === step ? 'border-teal-300 text-teal-200' : i < step ? 'border-teal-500/50 text-slate-300' : 'border-slate-700 text-slate-400')}>{i+1}. {label}</li>)}</ol>
      </header>
      <div ref={body} className="p-4 overflow-y-auto space-y-4">
        {step === 0 && <>
          <h3 className="font-semibold text-lg">{h.intro}</h3>
          <p className={hint}>{h.explain}</p>
          <label className="block">{h.budget}<input type="number" className={field} min="0.5" max="100" step="0.1" value={limit || ''}
            onChange={e => change({limit: Number(e.target.value)})}/></label>
          <div className="flex flex-wrap gap-2">{[1.9, 4.9, 9.9, 14.9].map(n =>
            <button type="button" key={n} className={button + ' px-3 text-xs aria-pressed:bg-teal-500/25 aria-pressed:border-teal-300 aria-pressed:text-white'} aria-pressed={limit === n} onClick={() => change({limit:n})}>{fmt(n)} kWh</button>)}</div>
          {!validLimit && <p className={warn}>{h.bounds}</p>}
          <div className={card}>
            {meter('power')}
            {meter('energy')}
            {energyLooksWrong && <p className={warn}>{h.suspiciousEnergy}</p>}
            <p className={hint}>{h.meter}</p>
          </div>
          {!live && <p className={warn}>{h.missing}</p>}
        </>}
        {step === 1 && <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-lg">{h.order}</h3>
              <p className={hint}>{h.hint}</p>
            </div>
            {loads.length > 0 && (
              <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-right tabular-nums">
                <div className="text-slate-400">{h.summaryLoads}: <strong className="text-white">{loads.length}/12</strong></div>
                <div className="text-teal-200">{h.summaryWatts}: <strong>{fmt(totalWatts)} W</strong></div>
              </div>
            )}
          </div>
          {loads.map((l, i) => {
            const st = states[l.id]
            const issue = deviceIssue(l, st)
            const measured = suggestMeasuredWatts(l.id, states, bindings)
            const curT = typeof st?.attributes.current_temperature === 'number' ? st.attributes.current_temperature : null
            const tgtT = typeof st?.attributes.temperature === 'number' ? st.attributes.temperature : null
            return (
              <article key={l.id} className={card} draggable
                onDragStart={e => e.dataTransfer.setData('text/plain', l.id)}
                onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); move(loads.findIndex(x => x.id === e.dataTransfer.getData('text/plain')), i) }}>
                <div className="flex flex-wrap items-center gap-2">
                  <GripVertical size={16} className="text-slate-500 shrink-0 cursor-grab"/>
                  <div className="flex-1 min-w-0 break-words">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{i+1}. {name(l.id)}</strong>
                      {i === 0 && <span className="rounded-md bg-teal-500/20 border border-teal-400/40 px-1.5 py-0.5 text-[10px] font-semibold text-teal-200">{h.firstOut}</span>}
                    </div>
                    <div className="text-xs text-slate-400 break-all">
                      {l.id}
                      {climate(l.id) && curT !== null && tgtT !== null && ` · ${fmt(curT)} °C → ${fmt(tgtT)} °C`}
                    </div>
                  </div>
                  <button type="button" className={button} aria-label={h.up} disabled={!i} onClick={() => move(i,i-1)}><ArrowUp size={14}/></button>
                  <button type="button" className={button} aria-label={h.down} disabled={i === loads.length-1} onClick={() => move(i,i+1)}><ArrowDown size={14}/></button>
                  <button type="button" className={button} aria-label={h.remove} onClick={() => change({ loads: loads.filter(x => x !== l) })}><X size={14}/></button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {measured !== null && (
                    <button type="button" className="rounded-lg border border-teal-400/50 bg-teal-500/15 px-2.5 py-1 text-xs font-semibold text-teal-200 hover:bg-teal-500/25 cursor-pointer" onClick={() => update(l.id, { watts: measured })}>
                      {h.measured} · {measured} W
                    </button>
                  )}
                  <span className="text-[11px] text-slate-400 mr-1">{h.quickWatts}:</span>
                  {WATT_PRESETS.map(w => (
                    <button type="button" key={w} onClick={() => update(l.id, { watts: w })}
                      className={`rounded-lg border px-2 py-1 text-xs cursor-pointer transition ${l.watts === w ? 'border-teal-300 bg-teal-500/20 text-white font-semibold' : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'}`}>
                      {w} W
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {(['watts','minutes','floor'] as const).map(k => k === 'floor' && !climate(l.id) ? null :
                    <label key={k}>{h[k]}<input className={field} type="number" inputMode="numeric" step="1"
                      min={k === 'watts' ? 10 : k === 'minutes' ? 5 : 12}
                      max={k === 'watts' ? 25000 : k === 'minutes' ? 60 : 25}
                      value={l[k] || ''}
                      onChange={e => update(l.id, { [k]: Number(e.target.value) })}/></label>)}
                </div>
                {!climate(l.id) && <label className={'flex items-start gap-2 cursor-pointer ' + warn}><input className="mt-0.5" type="checkbox" checked={l.approved}
                  onChange={e => update(l.id, {approved: e.target.checked})}/> <span>{h.approve}</span></label>}
                {!validLoad({...l, approved:true}) && <p className={warn}>{h.limits}</p>}
                {issue && <p className={warn}>{h.issues[issue]}</p>}
              </article>
            )
          })}
          {loads.length < 12 && <select aria-label={h.add} className={field} value="" disabled={!options.length} onChange={e => {
            const id = e.target.value
            if (!id) return
            const measured = suggestMeasuredWatts(id, states, bindings)
            change({ loads: [...loads, { id, watts: measured ?? (demo ? 1000 : 0), minutes: 15, floor: 16, approved: false }] })
          }}>
            <option value="">{options.length ? '+ ' + h.add : h.none}</option>
            {options.map(id => <option key={id} value={id}>{name(id)} · {id}</option>)}
          </select>}
        </>}
        {step === 2 && <>
          <div className={card}>
            {live ? <>
              <div className={hint}>{h.live}</div>
              <div className="text-2xl text-teal-200 font-bold tabular-nums">{fmt(live.forecast)} / {fmt(limit)} kWh</div>
              <progress className="accent-teal-400 w-full" max={limit} value={Math.min(limit, live.forecast)}/>
              {live.spent >= limit ? <p className={warn}>{h.over}</p> : <p>{h.need} · <strong>{fmt(live.required)} W</strong></p>}
              <p className="font-semibold">{!live.required ? h.within : live.next ? h.first + ' · ' + name(live.next.id) : h.unavailable}</p>
            </> : <p className={warn}>{h.missing}</p>}
            {loads.map((l, i) => {
              const issue = deviceIssue(l, states[l.id])
              return (
                <div className="border-t border-slate-800 pt-2 break-words" key={l.id}>
                  <div>{i+1}. <strong>{name(l.id)}</strong> · {fmt(l.watts)} W · {l.minutes} min {climate(l.id) && ' · ' + l.floor + ' °C'}</div>
                  <div className={issue ? 'text-xs text-amber-300 mt-0.5' : hint}>
                    {issue ? h.issues[issue] : Number(states[deadline(l.id)]?.state) > 0 ? h.paused : eligible(l, states, now) ? h.ready : h.hold}
                  </div>
                </div>
              )
            })}
            <p className={hint}>{h.rule}</p>
          </div>
          <div className={card}>
            <h3 className="font-semibold">{h.example}</h3>
            <label className="block">{h.exampleValue} · <strong>{fmt(sample)} kWh</strong>
              <input className="block w-full accent-teal-300 my-3" type="range" min="0" max={Math.max(12, limit * 2)} step="0.1"
                value={sample} onChange={e => setSample(Number(e.target.value))}/></label>
            <p>{h.exampleAfter} · <strong className="text-teal-200">{fmt(example)} kWh</strong></p>
            {!demo && <button type="button" className={button} disabled={busy} onClick={test}>{busy ? h.testing : h.history}</button>}
            {report?.count ? <div className="text-teal-200 text-xs space-y-0.5">
              <p>{h.hours} · <strong>{report.count}</strong></p><p>{h.above} · <strong>{report.above}</strong></p><p>{h.avoided} · <strong>{report.within}</strong></p>
              {history?.estimated && <p className="text-slate-400">{h.estimated}</p>}
            </div> : history !== undefined && <p className={hint}>{h.noHistory}</p>}
            <p className={hint}>{h.model}</p>
          </div>
          {!demo && <div className={card}>
            <h3 className="font-semibold">{h.install}</h3>
            {peakGuardConflict && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                <ShieldAlert size={16} className="shrink-0 mt-0.5 text-rose-400"/>
                <span>{h.conflictPeakGuard}</span>
              </div>
            )}
            <p className={hint}>{h.guide}</p><p className={warn}>{h.warning}</p>
            {(!devicesOK || !validPlan(plan)) && <p className={warn}>{h.invalid}</p>}
            {(recovering || installed === 'on') && <p className={warn}>{h.stop}</p>}
            <label className="flex items-start gap-2 cursor-pointer text-xs leading-relaxed">
              <input className="mt-0.5" type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
              <span>{h.confirm}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!allowed} className={primary} onClick={() => { if (allowed && yamlPreview) save(yamlPreview) }}>
                <Download size={16}/>{h.download}
              </button>
              {yamlPreview && (
                <>
                  <button type="button" className={button} onClick={() => setShowYaml(v => !v)}>
                    <Code2 size={15}/>{showYaml ? h.hideYaml : h.previewYaml}
                  </button>
                  <button type="button" className={button} onClick={copyYaml}>
                    {copied ? <Check size={15} className="text-emerald-400"/> : <Copy size={15}/>}
                    {copied ? h.copiedYaml : h.copyYaml}
                  </button>
                </>
              )}
            </div>
            {showYaml && yamlPreview && (
              <pre className="max-h-64 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] leading-relaxed text-slate-200">
                <code>{yamlPreview}</code>
              </pre>
            )}
          </div>}
        </>}
      </div>
      <footer className="p-4 flex justify-between border-t border-slate-800">
        <button type="button" className={button} onClick={() => step ? setStep(step-1) : close()}>{step ? h.back : h.close}</button>
        {step < 2 && <button type="button" className={primary} disabled={!nextOK} onClick={() => setStep(step+1)}>{h.next} →</button>}
        {step === 2 && <button type="button" className={button} onClick={close}>{h.close}</button>}
      </footer>
    </div>
  </dialog>
}
