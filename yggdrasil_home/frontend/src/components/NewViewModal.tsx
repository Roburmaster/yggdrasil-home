import { useState } from 'react'
import { LayoutDashboard, X } from 'lucide-react'
import type { NewViewTemplate } from '../hooks/useDashboardLayout'
import { useLanguage } from '../i18n/LanguageContext'

interface NewViewModalProps {
  open: boolean
  onClose: () => void
  onCreate: (name: string, template: NewViewTemplate) => void
}

export function NewViewModal({ open, onClose, onCreate }: NewViewModalProps) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [template, setTemplate] = useState<NewViewTemplate>('blank')

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    onCreate(name.trim(), template)
    setName('')
    setTemplate('blank')
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#0e1525] border border-slate-700/70 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <LayoutDashboard className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">{t.newViewTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">{t.viewNameLabel}</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.viewNamePlaceholder}
              className="w-full rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">
              {t.startTemplateLabel}
            </label>
            <div className="flex flex-col gap-2">
              {(
                [
                  { id: 'blank', label: t.templateBlank },
                  { id: 'minimal', label: t.templateMinimal },
                  { id: 'energy', label: t.templateEnergy },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTemplate(opt.id)}
                  className={`px-3.5 py-2.5 rounded-xl border text-left text-xs font-medium transition cursor-pointer ${
                    template === opt.id
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition cursor-pointer disabled:opacity-40"
            >
              {t.createViewBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
