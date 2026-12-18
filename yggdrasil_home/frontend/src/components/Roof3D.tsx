import type { RoofConfig } from '../types/floorplan'

interface Roof3DProps {
  roof: RoofConfig
  baseZ: number
  isFaded: boolean
  canvasW: number
  canvasH: number
}

/**
 * Ekte 3D-tak (Saltak, Skråtak/Pulttak, Flatt tak, Valmtak) med eksakt
 * CSS 3D-trigonometri slik at takflatene møtes presist i mønet.
 */
export function Roof3D({ roof, baseZ, isFaded, canvasW, canvasH }: Roof3DProps) {
  if (roof.type === 'none') return null

  const pitchRad = (roof.pitchDeg * Math.PI) / 180
  const invCos = 1 / Math.max(0.25, Math.cos(pitchRad))
  const opacity = isFaded ? 0.12 : 0.88

  const slopePanelStyle: React.CSSProperties = {
    background:
      'linear-gradient(180deg, rgba(56, 189, 248, 0.17) 0%, rgba(15, 23, 42, 0.42) 100%)',
    border: '1.5px solid rgba(56, 189, 248, 0.55)',
    boxShadow: 'inset 0 0 28px rgba(34, 211, 238, 0.14)',
    backfaceVisibility: 'visible',
  }

  return (
    <div
      className="absolute inset-[-1.5%] pointer-events-none transition-all duration-500 ease-out"
      style={{
        transformStyle: 'preserve-3d',
        transform: `translateZ(${baseZ}px)`,
        opacity,
      }}
    >
      {/* 1. FLATT TAK (Funkis med oppkant / attika) */}
      {roof.type === 'flat' && (
        <>
          <div
            className="absolute inset-0 rounded-2xl"
            style={{
              background:
                'linear-gradient(135deg, rgba(56,189,248,0.14) 0%, rgba(15,23,42,0.5) 100%)',
              border: '2px solid rgba(56, 189, 248, 0.65)',
              boxShadow: 'inset 0 0 32px rgba(34,211,238,0.16)',
            }}
          />
          {/* Opphøyd attika-kant / parapet */}
          <div
            className="absolute inset-0 rounded-2xl"
            style={{
              transform: 'translateZ(12px)',
              border: '1.5px dashed rgba(125, 211, 252, 0.5)',
              background: 'rgba(34, 211, 238, 0.04)',
            }}
          />
          {/* Subtilt overlys / takvindu-omriss */}
          <div
            className="absolute left-[32%] top-[28%] w-[36%] h-[44%] rounded-lg"
            style={{
              transform: 'translateZ(13px)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background: 'rgba(56, 189, 248, 0.08)',
            }}
          />
        </>
      )}

      {/* 2. SALTAK (2 skråtak som møtes i mønet — retning 0/2 = langs X, 1/3 = langs Y) */}
      {roof.type === 'gable' && (
        <>
          {/* Takfot-ramme */}
          <div
            className="absolute inset-0 rounded-xl"
            style={{ border: '1.5px dashed rgba(56, 189, 248, 0.35)' }}
          />
          {roof.direction % 2 === 0 ? (
            <>
              {/* Bakre / øvre skråflate (strekker seg i +Y: rotateX(+θ) løfter mønet opp i +Z) */}
              <div
                className="absolute left-0 top-0 w-full rounded-t-xl"
                style={{
                  ...slopePanelStyle,
                  height: `${(50 * invCos).toFixed(3)}%`,
                  transformOrigin: 'top center',
                  transform: `rotateX(${roof.pitchDeg}deg)`,
                  borderBottom: '2.5px solid rgba(125, 211, 252, 0.95)',
                }}
              />
              {/* Fremre / nedre skråflate (strekker seg i -Y: rotateX(-θ) løfter mønet opp i +Z) */}
              <div
                className="absolute left-0 bottom-0 w-full rounded-b-xl"
                style={{
                  ...slopePanelStyle,
                  height: `${(50 * invCos).toFixed(3)}%`,
                  transformOrigin: 'bottom center',
                  transform: `rotateX(${-roof.pitchDeg}deg)`,
                  borderTop: '2.5px solid rgba(125, 211, 252, 0.95)',
                }}
              />
            </>
          ) : (
            <>
              {/* Venstre skråflate */}
              <div
                className="absolute left-0 top-0 h-full rounded-l-xl"
                style={{
                  ...slopePanelStyle,
                  width: `${(50 * invCos).toFixed(3)}%`,
                  transformOrigin: 'left center',
                  transform: `rotateY(${-roof.pitchDeg}deg)`,
                  borderRight: '2.5px solid rgba(125, 211, 252, 0.95)',
                }}
              />
              {/* Høyre skråflate */}
              <div
                className="absolute right-0 top-0 h-full rounded-r-xl"
                style={{
                  ...slopePanelStyle,
                  width: `${(50 * invCos).toFixed(3)}%`,
                  transformOrigin: 'right center',
                  transform: `rotateY(${roof.pitchDeg}deg)`,
                  borderLeft: '2.5px solid rgba(125, 211, 252, 0.95)',
                }}
              />
            </>
          )}
        </>
      )}

      {/* 3. SKRÅTAK / PULTTAK (Enkelt moderne skråtak i valgfri 90°-retning) */}
      {roof.type === 'shed' && (
        <>
          <div
            className="absolute inset-0 rounded-xl"
            style={{ border: '1.5px dashed rgba(56, 189, 248, 0.3)' }}
          />
          {roof.direction === 0 && (
            <div
              className="absolute left-0 bottom-0 w-full rounded-xl"
              style={{
                ...slopePanelStyle,
                height: `${(100 * invCos).toFixed(3)}%`,
                transformOrigin: 'bottom center',
                transform: `rotateX(${-roof.pitchDeg}deg)`,
                borderTop: '2.5px solid rgba(125, 211, 252, 0.95)',
              }}
            />
          )}
          {roof.direction === 1 && (
            <div
              className="absolute left-0 top-0 h-full rounded-xl"
              style={{
                ...slopePanelStyle,
                width: `${(100 * invCos).toFixed(3)}%`,
                transformOrigin: 'left center',
                transform: `rotateY(${-roof.pitchDeg}deg)`,
                borderRight: '2.5px solid rgba(125, 211, 252, 0.95)',
              }}
            />
          )}
          {roof.direction === 2 && (
            <div
              className="absolute left-0 top-0 w-full rounded-xl"
              style={{
                ...slopePanelStyle,
                height: `${(100 * invCos).toFixed(3)}%`,
                transformOrigin: 'top center',
                transform: `rotateX(${roof.pitchDeg}deg)`,
                borderBottom: '2.5px solid rgba(125, 211, 252, 0.95)',
              }}
            />
          )}
          {roof.direction === 3 && (
            <div
              className="absolute right-0 top-0 h-full rounded-xl"
              style={{
                ...slopePanelStyle,
                width: `${(100 * invCos).toFixed(3)}%`,
                transformOrigin: 'right center',
                transform: `rotateY(${roof.pitchDeg}deg)`,
                borderLeft: '2.5px solid rgba(125, 211, 252, 0.95)',
              }}
            />
          )}
        </>
      )}

      {/* 4. VALMTAK (4-sidig skråtak med opphøyd møneplan + hjørnegrader) */}
      {roof.type === 'hip' && (
        <>
          {/* Takfot */}
          <svg viewBox={`0 0 ${canvasW} ${canvasH}`} className="w-full h-full overflow-visible">
            <rect
              x="6"
              y="6"
              width={canvasW - 12}
              height={canvasH - 12}
              rx="14"
              fill="rgba(34, 211, 238, 0.06)"
              stroke="rgba(56, 189, 248, 0.55)"
              strokeWidth="2"
            />
            {roof.direction % 2 === 0 ? (
              <>
                <line x1="6" y1="6" x2={canvasW * 0.24} y2={canvasH / 2} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1="6" y1={canvasH - 6} x2={canvasW * 0.24} y2={canvasH / 2} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1={canvasW - 6} y1="6" x2={canvasW * 0.76} y2={canvasH / 2} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1={canvasW - 6} y1={canvasH - 6} x2={canvasW * 0.76} y2={canvasH / 2} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
              </>
            ) : (
              <>
                <line x1="6" y1="6" x2={canvasW / 2} y2={canvasH * 0.24} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1={canvasW - 6} y1="6" x2={canvasW / 2} y2={canvasH * 0.24} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1="6" y1={canvasH - 6} x2={canvasW / 2} y2={canvasH * 0.76} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
                <line x1={canvasW - 6} y1={canvasH - 6} x2={canvasW / 2} y2={canvasH * 0.76} stroke="rgba(125, 211, 252, 0.6)" strokeWidth="2" />
              </>
            )}
          </svg>
          {/* Opphøyd 3D mønekam */}
          <div
            className="absolute"
            style={
              roof.direction % 2 === 0
                ? {
                    left: '24%',
                    top: '50%',
                    width: '52%',
                    height: '3px',
                    background: 'rgba(125, 211, 252, 0.95)',
                    boxShadow: '0 0 16px rgba(56, 189, 248, 0.9)',
                    transform: `translateY(-50%) translateZ(${Math.round(Math.tan(pitchRad) * 140)}px)`,
                  }
                : {
                    left: '50%',
                    top: '24%',
                    width: '3px',
                    height: '52%',
                    background: 'rgba(125, 211, 252, 0.95)',
                    boxShadow: '0 0 16px rgba(56, 189, 248, 0.9)',
                    transform: `translateX(-50%) translateZ(${Math.round(Math.tan(pitchRad) * 140)}px)`,
                  }
            }
          />
        </>
      )}
    </div>
  )
}
