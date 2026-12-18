import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileCode2, Upload, X } from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import { importHaYamlToVanaheimGraph } from '../compiler/importFromHaYaml'
import type { VanaheimGraph } from '../types/graph'

export interface ImportYamlModalProps {
  existingIds: string[]
  onImport: (graph: VanaheimGraph) => void
  onClose: () => void
}

export function ImportYamlModal({ existingIds, onImport, onClose }: ImportYamlModalProps) {
  const { t } = useLanguage()
  const vt = t.vanaheim
  const [yamlText, setYamlText] = useState('')

  const preview = useMemo(() => {
    if (!yamlText.trim()) return null
    return importHaYamlToVanaheimGraph(yamlText)
  }, [yamlText])

  const handleConfirm = () => {
    if (!preview || !preview.ok) return
    let candidateId = preview.graph.id
    let suffix = 2
    const taken = new Set(existingIds)
    while (taken.has(candidateId)) {
      candidateId = `${preview.graph.id.slice(0, 56)}_${suffix++}`
    }
    onImport({ ...preview.graph, id: candidateId })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 bg-slate-900/70">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">{vt.importModalTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          <p className="text-xs text-slate-400">{vt.importModalDesc}</p>
          <textarea
            value={yamlText}
            onChange={(e) => setYamlText(e.target.value)}
            rows={12}
            spellCheck={false}
            placeholder={`alias: My Automation\ntriggers:\n  - trigger: time\n    at: "19:30:00"\nactions:\n  - action: light.turn_on\n    target:\n      entity_id: light.example`}
            className="w-full rounded-xl border border-slate-700 bg-slate-900/90 p-3 font-mono text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          />

          {preview && !preview.ok && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{preview.error}</span>
            </div>
          )}

          {preview && preview.ok && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                {vt.importReadySummary(preview.graph.name, preview.graph.nodes.length, preview.graph.edges.length)}
              </div>
              {preview.warnings.map((w, i) => (
                <div key={i} className="text-[11px] text-amber-200">
                  • {w}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-900/70">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            {vt.closeBtn}
          </button>
          <button
            type="button"
            disabled={!preview || !preview.ok}
            onClick={handleConfirm}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Upload className="w-3.5 h-3.5" />
            {vt.importConfirmBtn}
          </button>
        </div>
      </div>
    </div>
  )
}
