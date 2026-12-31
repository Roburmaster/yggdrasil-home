import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, FileCode2, ShieldCheck, X } from 'lucide-react'
import { EFFEKTVAKT_RULES, type EntityBindings } from '../config/haEntities'
import { EARLIER_LIMIT_KW, powerGoals, usePowerGoals } from '../config/powerLimit'
import { useLanguage } from '../i18n/LanguageContext'
import type { HAEntityState } from '../types/ha'
import { generatePeakGuardHaPackage } from '../utils/haPackageExport'

interface PeakGuardPackageModalProps {
  open: boolean
  onClose: () => void
  bindings: EntityBindings
  states: Record<string, HAEntityState>
}

export function PeakGuardPackageModal({
  open,
  onClose,
  bindings,
  states,
}: PeakGuardPackageModalProps) {
  const { t } = useLanguage()

  // The package needs limits. Without a chosen one, this is only where the person starts.
  const chosen = usePowerGoals()
  const goals = useMemo(() => chosen ?? powerGoals(EARLIER_LIMIT_KW)!, [chosen])

  const [powerEntityId, setPowerEntityId] = useState('')
  const [climateEntityId, setClimateEntityId] = useState('')
  const [includeEnergyHelpers, setIncludeEnergyHelpers] = useState(true)
  const [hourlyEnergyEntityId, setHourlyEnergyEntityId] = useState('')
  const [hourlyForecastEntityId, setHourlyForecastEntityId] = useState('')
  const [notifyService, setNotifyService] = useState('')
  const [cutForecastKwh, setCutForecastKwh] = useState<number>(goals.cutForecastKwh)
  const [cutHourlyKwh, setCutHourlyKwh] = useState<number>(goals.cutHourlyKwh)
  const [resetForecastKwh, setResetForecastKwh] = useState<number>(goals.resetForecastKwh)
  const [cutTargetTempC, setCutTargetTempC] = useState<number>(EFFEKTVAKT_RULES.cutTargetTempC)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setPowerEntityId(bindings.totalPower || 'sensor.main_power_meter')
    setClimateEntityId(bindings.primaryClimate || 'climate.primary_heater')
    const hasHaEnergyHelpers = Boolean(bindings.hourlyEnergyKwh && bindings.hourlyForecastKwh)
    setIncludeEnergyHelpers(!hasHaEnergyHelpers)
    setHourlyEnergyEntityId(bindings.hourlyEnergyKwh || 'sensor.yggdrasil_energy_hourly')
    setHourlyForecastEntityId(bindings.hourlyForecastKwh || 'sensor.yggdrasil_hourly_forecast')
    setNotifyService('')
    setCutForecastKwh(goals.cutForecastKwh)
    setCutHourlyKwh(goals.cutHourlyKwh)
    setResetForecastKwh(goals.resetForecastKwh)
    setCutTargetTempC(EFFEKTVAKT_RULES.cutTargetTempC)
    setCopied(false)
  }, [open, bindings, goals])

  const powerOptions = useMemo(
    () =>
      Object.values(states)
        .filter(
          (e) =>
            e.entity_id.startsWith('sensor.') &&
            (e.attributes.unit_of_measurement === 'W' || e.attributes.unit_of_measurement === 'kW')
        )
        .sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
    [states]
  )

  const climateOptions = useMemo(
    () =>
      Object.values(states)
        .filter((e) => e.entity_id.startsWith('climate.'))
        .sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
    [states]
  )

  const energyOptions = useMemo(
    () =>
      Object.values(states)
        .filter(
          (e) =>
            e.entity_id.startsWith('sensor.') &&
            (e.attributes.unit_of_measurement === 'kWh' || e.attributes.unit_of_measurement === 'Wh')
        )
        .sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
    [states]
  )

  const generated = useMemo(
    () =>
      generatePeakGuardHaPackage({
        powerEntityId,
        climateEntityId,
        includeEnergyHelpers,
        hourlyEnergyEntityId,
        hourlyForecastEntityId,
        cutForecastKwh,
        cutForecastMinutes: EFFEKTVAKT_RULES.cutForecastMinutes,
        cutHourlyKwh,
        cutTargetTempC,
        resetForecastKwh,
        resetForecastMinutes: EFFEKTVAKT_RULES.resetForecastMinutes,
        notifyService,
      }),
    [
      powerEntityId,
      climateEntityId,
      includeEnergyHelpers,
      hourlyEnergyEntityId,
      hourlyForecastEntityId,
      cutForecastKwh,
      cutHourlyKwh,
      cutTargetTempC,
      resetForecastKwh,
      notifyService,
    ]
  )

  if (!open) return null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generated.yaml)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  const handleDownload = () => {
    const blob = new Blob([generated.yaml], { type: 'text/yaml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = generated.filename
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileCode2 className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-white">{t.haPackage.title}</h2>
              <p className="text-xs text-slate-400 mt-0.5">{t.haPackage.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 text-xs">
          {/* Entitetsvalg */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-slate-300 font-medium">{t.haPackage.powerSensor}</span>
              <input
                type="text"
                list="ygg-power-sensors"
                value={powerEntityId}
                onChange={(e) => setPowerEntityId(e.target.value)}
                placeholder="sensor.main_power_meter"
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
              />
              <datalist id="ygg-power-sensors">
                {powerOptions.map((e) => (
                  <option key={e.entity_id} value={e.entity_id}>
                    {String(e.attributes.friendly_name ?? e.entity_id)}
                  </option>
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="text-slate-300 font-medium">{t.haPackage.climateEntity}</span>
              <input
                type="text"
                list="ygg-climate-entities"
                value={climateEntityId}
                onChange={(e) => setClimateEntityId(e.target.value)}
                placeholder="climate.primary_heater"
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
              />
              <datalist id="ygg-climate-entities">
                {climateOptions.map((e) => (
                  <option key={e.entity_id} value={e.entity_id}>
                    {String(e.attributes.friendly_name ?? e.entity_id)}
                  </option>
                ))}
              </datalist>
            </label>
          </div>

          {/* Toggle for energihjelpere */}
          <label className="flex items-start gap-2.5 rounded-xl bg-slate-900/70 border border-slate-800 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={includeEnergyHelpers}
              onChange={(e) => setIncludeEnergyHelpers(e.target.checked)}
              className="mt-0.5 accent-cyan-400"
            />
            <span className="text-slate-200 leading-relaxed">{t.haPackage.includeEnergyHelpers}</span>
          </label>

          {!includeEnergyHelpers && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-slate-300 font-medium">{t.haPackage.hourlySensor}</span>
                <input
                  type="text"
                  list="ygg-energy-sensors"
                  value={hourlyEnergyEntityId}
                  onChange={(e) => setHourlyEnergyEntityId(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
                />
              </label>
              <label className="block">
                <span className="text-slate-300 font-medium">{t.haPackage.forecastSensor}</span>
                <input
                  type="text"
                  list="ygg-energy-sensors"
                  value={hourlyForecastEntityId}
                  onChange={(e) => setHourlyForecastEntityId(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
                />
              </label>
              <datalist id="ygg-energy-sensors">
                {energyOptions.map((e) => (
                  <option key={e.entity_id} value={e.entity_id}>
                    {String(e.attributes.friendly_name ?? e.entity_id)}
                  </option>
                ))}
              </datalist>
            </div>
          )}

          {/* Terskelverdier */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="block">
              <span className="text-slate-400">{t.haPackage.cutForecastLabel}</span>
              <input
                type="number"
                step="0.1"
                value={cutForecastKwh}
                onChange={(e) => setCutForecastKwh(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">{t.haPackage.cutHourlyLabel}</span>
              <input
                type="number"
                step="0.1"
                value={cutHourlyKwh}
                onChange={(e) => setCutHourlyKwh(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">{t.haPackage.resetForecastLabel}</span>
              <input
                type="number"
                step="0.1"
                value={resetForecastKwh}
                onChange={(e) => setResetForecastKwh(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">{t.haPackage.cutTempLabel}</span>
              <input
                type="number"
                step="0.5"
                value={cutTargetTempC}
                onChange={(e) => setCutTargetTempC(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 tabular-nums"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-slate-300 font-medium">{t.haPackage.notifyService}</span>
            <input
              type="text"
              value={notifyService}
              onChange={(e) => setNotifyService(e.target.value)}
              placeholder="notify.notify"
              className="mt-1 w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
            />
          </label>

          {generated.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-amber-200 space-y-1">
              {generated.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {/* YAML-forhåndsvisning */}
          <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900/90 border-b border-slate-800">
              <span className="font-mono text-[11px] text-cyan-300">{generated.filename}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? t.haPackage.copiedBtn : t.haPackage.copyBtn}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 font-semibold transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t.haPackage.downloadBtn}
                </button>
              </div>
            </div>
            <pre className="p-3.5 text-[11px] leading-relaxed text-slate-200 font-mono overflow-x-auto max-h-72">
              {generated.yaml}
            </pre>
          </div>

          {/* 3-stegs veiledning */}
          <div className="rounded-xl bg-emerald-950/20 border border-emerald-500/25 p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck className="w-4 h-4" />
              <span>{t.haPackage.installTitle}</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-slate-300 leading-relaxed">
              {t.haPackage.installSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PeakGuardPackageModal
