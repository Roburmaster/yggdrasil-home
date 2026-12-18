import { useMemo, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Code2, Copy, Download, X } from 'lucide-react'
import { useLanguage } from '../../i18n/LanguageContext'
import type { CompiledGraphResult } from '../types/graph'

interface FullYamlPanelProps {
  graphId: string
  compiled: CompiledGraphResult
  selectedNodeId: string | null
  onSelectNodeFromYaml: (nodeId: string) => void
  onHoverNodeFromYaml: (nodeId: string | null) => void
  onClose: () => void
}

export function FullYamlPanel({
  graphId,
  compiled,
  selectedNodeId,
  onSelectNodeFromYaml,
  onHoverNodeFromYaml,
  onClose,
}: FullYamlPanelProps) {
  const { lang, t } = useLanguage()
  const [copied, setCopied] = useState(false)

  const lines = useMemo(() => compiled.yaml.split('\n'), [compiled.yaml])

  // Map 1-based line number -> narrowest nodeId covering that line
  const lineToNodeId = useMemo(() => {
    const map = new Map<number, string>()
    const entries = Object.entries(compiled.sourceMap).sort(
      (a, b) => (a[1].endLine - a[1].startLine) - (b[1].endLine - b[1].startLine)
    )
    for (const [nodeId, range] of entries) {
      for (let ln = range.startLine; ln <= range.endLine; ln++) {
        if (!map.has(ln)) map.set(ln, nodeId)
      }
    }
    return map
  }, [compiled.sourceMap])

  const selectedRange = selectedNodeId ? compiled.sourceMap[selectedNodeId] : undefined
  const errorCount = compiled.diagnostics.filter((d) => d.severity === 'error').length
  const warningCount = compiled.diagnostics.filter((d) => d.severity === 'warning').length

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(compiled.yaml)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // clipboard unavailable
    }
  }

  const handleDownload = () => {
    const blob = new Blob([compiled.yaml + '\n'], { type: 'text/yaml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `vanaheim_${graphId}.yaml`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="border-t border-slate-800/90 bg-slate-950/95 flex flex-col h-[270px]">
      {/* Header bar */}
      <div className="px-3.5 py-2 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Code2 className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-semibold text-white">{t.vanaheimFullYamlTitle}</span>
          {errorCount === 0 ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-semibold text-emerald-300">
              <CheckCircle2 className="w-3 h-3" />
              {t.vanaheimValidYaml}
              {warningCount > 0 ? ` · ${warningCount} ${t.vanaheimWarnings}` : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-[10px] font-semibold text-rose-300">
              <AlertTriangle className="w-3 h-3" />
              {errorCount} {t.vanaheimErrors}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-200 hover:border-cyan-500/50 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? t.vanaheimCopied : t.vanaheimCopyYaml}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-200 hover:border-cyan-500/50 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.yaml</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Split view: YAML code left, Diagnostics right */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2 overflow-auto font-mono text-[11px] leading-5 py-2 border-r border-slate-800/80">
          {lines.map((line, idx) => {
            const lineNum = idx + 1
            const linkedNode = lineToNodeId.get(lineNum)
            const isHighlighted =
              selectedRange && lineNum >= selectedRange.startLine && lineNum <= selectedRange.endLine
            return (
              <div
                key={lineNum}
                onClick={() => {
                  if (linkedNode) onSelectNodeFromYaml(linkedNode)
                }}
                onMouseEnter={() => onHoverNodeFromYaml(linkedNode ?? null)}
                onMouseLeave={() => onHoverNodeFromYaml(null)}
                className={`px-3 flex gap-3 select-text ${
                  linkedNode ? 'cursor-pointer' : ''
                } ${
                  isHighlighted
                    ? 'bg-cyan-500/15 border-l-2 border-cyan-400'
                    : linkedNode
                      ? 'hover:bg-slate-800/60 border-l-2 border-transparent'
                      : 'border-l-2 border-transparent'
                }`}
              >
                <span className="w-7 text-right text-slate-600 select-none shrink-0 tabular-nums">
                  {lineNum}
                </span>
                <span className="text-slate-200 whitespace-pre">{line || ' '}</span>
              </div>
            )
          })}
        </div>

        {/* Diagnostics list */}
        <div className="overflow-auto p-2.5 space-y-1.5 bg-slate-950/60">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-1">
            {t.vanaheimDiagnosticsTitle} ({compiled.diagnostics.length})
          </div>
          {compiled.diagnostics.length === 0 ? (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t.vanaheimNoDiagnostics}</span>
            </div>
          ) : (
            compiled.diagnostics.map((d, idx) => (
              <button
                key={`${d.code}-${idx}`}
                type="button"
                onClick={() => {
                  if (d.nodeId) onSelectNodeFromYaml(d.nodeId)
                }}
                className={`w-full text-left p-2 rounded-lg border text-[11px] flex items-start gap-2 transition ${
                  d.nodeId ? 'cursor-pointer hover:brightness-110' : 'cursor-default'
                } ${
                  d.severity === 'error'
                    ? 'bg-rose-950/45 border-rose-500/40 text-rose-200'
                    : d.severity === 'info'
                      ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                      : 'bg-amber-950/35 border-amber-500/35 text-amber-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{lang === 'nb' ? d.messageNb : d.messageEn}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
