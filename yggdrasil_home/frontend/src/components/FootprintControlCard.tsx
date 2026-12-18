import { useState } from 'react'
import { Minus, Plus, Ruler, Trash2 } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { FloorplanFloor } from '../types/floorplan'
import { formatNumberNb } from '../utils/format'

interface FootprintControlCardProps {
  floor: FloorplanFloor
  floorCount: number
  onScaleAreaM2: (targetM2: number, keepRoomM2: boolean, applyAll: boolean) => void
  onSetDimensions: (widthM: number, heightM: number, keepRoomM2: boolean, applyAll: boolean) => void
  onDeleteFloor?: () => void
}

export function FootprintControlCard({
  floor,
  floorCount,
  onScaleAreaM2,
  onSetDimensions,
  onDeleteFloor,
}: FootprintControlCardProps) {
  const { t, locale } = useLanguage()
  const [keepRoomM2, setKeepRoomM2] = useState(true)

  const footprintM2 = floor.widthM * floor.heightM

  return (
    <section className="glass-card rounded-2xl p-4 flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Ruler className="w-4 h-4 text-cyan-400 shrink-0" />
          <h3 className="font-semibold uppercase tracking-wider text-slate-200 truncate">
            {t.footprintTitle}
          </h3>
        </div>
        <span className="text-sm font-bold text-cyan-300 tabular-nums shrink-0">
          {formatNumberNb(footprintM2, 1, locale)} m²
        </span>
      </div>

      {/* Grunnflate (m²) med +/- 5 m², direkte input og slider */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onScaleAreaM2(Math.max(15, footprintM2 - 5), keepRoomM2, false)}
          title="-5 m²"
          className="w-8 h-8 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-cyan-500/50 cursor-pointer shrink-0"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <input
          type="number"
          step="1"
          min="15"
          max="450"
          value={Math.round(footprintM2)}
          onChange={(e) => {
            const v = Number.parseFloat(e.target.value)
            if (Number.isFinite(v) && v >= 15) onScaleAreaM2(v, keepRoomM2, false)
          }}
          className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-center text-white font-semibold tabular-nums"
        />
        <button
          type="button"
          onClick={() => onScaleAreaM2(Math.min(450, footprintM2 + 5), keepRoomM2, false)}
          title="+5 m²"
          className="w-8 h-8 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 flex items-center justify-center hover:border-cyan-500/50 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <input
        type="range"
        min={20}
        max={300}
        step={2}
        value={Math.min(300, Math.max(20, Math.round(footprintM2)))}
        onChange={(e) => onScaleAreaM2(Number(e.target.value), keepRoomM2, false)}
        className="accent-cyan-400"
      />

      {/* Bredde × Dybde (m) */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-slate-400 block mb-0.5">{t.floorWidthLabel}</label>
          <input
            type="number"
            step="0.2"
            min="3"
            max="60"
            value={Number(floor.widthM.toFixed(1))}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value)
              if (Number.isFinite(v) && v >= 3) onSetDimensions(v, floor.heightM, keepRoomM2, false)
            }}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white tabular-nums"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-0.5">{t.floorDepthLabel}</label>
          <input
            type="number"
            step="0.2"
            min="3"
            max="45"
            value={Number(floor.heightM.toFixed(1))}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value)
              if (Number.isFinite(v) && v >= 3) onSetDimensions(floor.widthM, v, keepRoomM2, false)
            }}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white tabular-nums"
          />
        </div>
      </div>

      {/* Valg: Behold rommenes eksakte m² ved endring av grunnflate */}
      <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer leading-snug">
        <input
          type="checkbox"
          checked={keepRoomM2}
          onChange={(e) => setKeepRoomM2(e.target.checked)}
          className="accent-cyan-400 mt-0.5"
        />
        <span>{t.keepRoomSizeLabel}</span>
      </label>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
        {floorCount > 1 ? (
          <button
            type="button"
            onClick={() => onSetDimensions(floor.widthM, floor.heightM, keepRoomM2, true)}
            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-cyan-200 cursor-pointer"
          >
            {t.applyAllFloorsBtn}
          </button>
        ) : (
          <span />
        )}

        {floorCount > 1 && onDeleteFloor && (
          <button
            type="button"
            onClick={onDeleteFloor}
            className="text-rose-400 hover:text-rose-300 text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            {t.deleteFloorBtn}
          </button>
        )}
      </div>
    </section>
  )
}
