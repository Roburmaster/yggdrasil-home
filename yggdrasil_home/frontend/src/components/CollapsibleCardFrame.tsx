import type { PointerEvent, ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Columns2, GripVertical, Pencil, Square, Trash2 } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { CardWidth } from '../types/layout'

interface CollapsibleCardFrameProps {
  id: string
  /** Starts dragging the card, in edit mode. */
  onDragStart: (event: PointerEvent<HTMLElement>) => void
  title: string
  summaryValue?: string
  summaryTone?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'slate'
  collapsed: boolean
  onToggleCollapse: () => void
  editMode: boolean
  width: CardWidth
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onToggleWidth: () => void
  onRemove: () => void
  onEdit?: () => void
  children: ReactNode
}

const SUMMARY_TONE_CLASS = {
  cyan: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/25',
  emerald: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
  amber: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
  rose: 'text-rose-300 bg-rose-500/10 border-rose-500/25',
  slate: 'text-slate-200 bg-slate-800/80 border-slate-700/80',
} as const

export function CollapsibleCardFrame({
  id,
  onDragStart,
  title,
  summaryValue,
  summaryTone = 'slate',
  collapsed,
  onToggleCollapse,
  editMode,
  width,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onToggleWidth,
  onRemove,
  onEdit,
  children,
}: CollapsibleCardFrameProps) {
  const { t } = useLanguage()

  return (
    <div
      data-card-id={id}
      className={`relative flex flex-col transition-all ${
        width === 'full' ? 'lg:col-span-2' : 'lg:col-span-1'
      } ${editMode ? 'ring-1 ring-cyan-500/35 rounded-2xl p-1.5 bg-cyan-500/[0.03]' : ''}`}
    >
      {/* Redigeringslinje når Tilpass-modus er aktiv */}
      {editMode && (
        <div
          onPointerDown={onDragStart}
          title={t.dragCard}
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 mb-1.5 min-h-11 rounded-xl bg-slate-900/90 border border-slate-700/80 text-xs touch-none select-none cursor-grab"
        >
          <span className="flex items-center gap-1.5 min-w-0 font-medium text-cyan-200">
            <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="truncate">{title}</span>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                title={t.editCard}
                aria-label={t.editCard}
                className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={onMoveUp}
              title={t.moveUp}
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={onMoveDown}
              title={t.moveDown}
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleWidth}
              title={width === 'full' ? t.widthHalf : t.widthFull}
              className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              {width === 'full' ? <Columns2 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline text-[11px]">{width === 'full' ? '2/2' : '1/2'}</span>
            </button>
            <button
              type="button"
              onClick={onRemove}
              title={t.removeCard}
              className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* In edit mode the card itself is a handle too, so nothing is switched on by accident. Fingers scroll here. */}
      {editMode && (
        <div
          onPointerDown={(event) => { if (event.pointerType !== 'touch') onDragStart(event) }}
          className="absolute inset-x-0 bottom-0 top-14 z-20 cursor-grab"
        />
      )}

      {/* Minimert tilstand: kompakt 1-linjes oppsummeringskort */}
      {collapsed ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="glass-card rounded-2xl px-4 py-3 flex items-center justify-between gap-3 w-full text-left hover:border-slate-600/80 transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-sm font-semibold text-slate-200 truncate">{title}</span>
          </div>
          {summaryValue && (
            <span
              className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold border tabular-nums shrink-0 ${SUMMARY_TONE_CLASS[summaryTone]}`}
            >
              {summaryValue}
            </span>
          )}
        </button>
      ) : (
        <div className="relative flex-1 flex flex-col">
          {/* Diskret minimer-knapp i øvre høyre hjørne */}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={t.minimizeCard}
            aria-label={t.minimizeCard}
            className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-lg bg-slate-900/75 hover:bg-slate-800 border border-slate-700/60 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          {children}
        </div>
      )}
    </div>
  )
}
