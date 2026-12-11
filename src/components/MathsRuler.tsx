import React, { useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import type { RulerState } from '../types/board';

interface MathsRulerProps {
  ruler: RulerState;
  onChange: (next: RulerState) => void;
  onClose: () => void;
  isDark: boolean;
}

export const MathsRuler: React.FC<MathsRulerProps> = ({
  ruler,
  onChange,
  onClose,
  isDark,
}) => {
  const dragRef = useRef<{
    mode: 'move' | 'rotate';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origAngle: number;
    startPointerAngle: number;
  } | null>(null);

  if (!ruler.visible) return null;

  const handleBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      origX: ruler.x,
      origY: ruler.y,
      origAngle: ruler.angle,
      startPointerAngle: 0,
    };
  };

  const handleRotatePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = (e.currentTarget.closest('[data-ruler-root]') as HTMLElement)?.getBoundingClientRect();
    const centerX = rect ? rect.left + rect.width / 2 : ruler.x;
    const centerY = rect ? rect.top + rect.height / 2 : ruler.y;
    const startPointerAngle = (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI;
    dragRef.current = {
      mode: 'rotate',
      startX: centerX,
      startY: centerY,
      origX: ruler.x,
      origY: ruler.y,
      origAngle: ruler.angle,
      startPointerAngle,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();

    if (drag.mode === 'move') {
      onChange({
        ...ruler,
        x: drag.origX + (e.clientX - drag.startX),
        y: drag.origY + (e.clientY - drag.startY),
      });
    } else {
      const currentAngle =
        (Math.atan2(e.clientY - drag.startY, e.clientX - drag.startX) * 180) / Math.PI;
      let nextAngle = drag.origAngle + (currentAngle - drag.startPointerAngle);
      // Normalize to -180..180
      nextAngle = ((((nextAngle + 180) % 360) + 360) % 360) - 180;
      // Snap gently near common maths angles (0, 30, 45, 60, 90, -30, -45, -60, -90, 180)
      const snapTargets = [-180, -135, -90, -60, -45, -30, 0, 30, 45, 60, 90, 135, 180];
      for (const target of snapTargets) {
        if (Math.abs(nextAngle - target) < 2.5) {
          nextAngle = target;
          break;
        }
      }
      onChange({ ...ruler, angle: Math.round(nextAngle * 2) / 2 });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragRef.current) {
      e.stopPropagation();
      dragRef.current = null;
    }
  };

  // Generate cm/mm ticks (40px = 1 cm)
  const cmStep = 40;
  const totalCm = Math.floor(ruler.length / cmStep);
  const ticks: React.ReactNode[] = [];
  for (let i = 0; i <= totalCm * 5; i++) {
    const xPos = i * (cmStep / 5);
    if (xPos > ruler.length - 12) break;
    const isMajor = i % 5 === 0;
    const cmLabel = i / 5;
    ticks.push(
      <g key={i}>
        <line
          x1={xPos + 10}
          y1={0}
          x2={xPos + 10}
          y2={isMajor ? 16 : 9}
          stroke={isDark ? 'rgba(248,250,252,0.85)' : 'rgba(15,23,42,0.75)'}
          strokeWidth={isMajor ? 1.4 : 0.9}
        />
        {isMajor && (
          <text
            x={xPos + 10}
            y={27}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill={isDark ? 'rgba(248,250,252,0.85)' : 'rgba(15,23,42,0.8)'}
            style={{ fontFamily: '"IBM Plex Mono", monospace' }}
          >
            {cmLabel}
          </text>
        )}
      </g>
    );
  }

  return (
    <div
      data-ruler-root
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        left: ruler.x,
        top: ruler.y,
        width: ruler.length,
        height: 68,
        transform: `translate(-50%, -50%) rotate(${ruler.angle}deg)`,
        touchAction: 'none',
      }}
      className={`absolute z-20 select-none rounded-md border shadow-lg backdrop-blur-sm transition-shadow ${
        isDark
          ? 'border-sky-300/45 bg-slate-800/75 text-slate-100'
          : 'border-sky-600/35 bg-sky-50/80 text-slate-900'
      }`}
    >
      {/* Draggable Ruler Surface */}
      <div
        onPointerDown={handleBodyPointerDown}
        className="relative h-full w-full cursor-grab active:cursor-grabbing"
        title="Drag ruler to move. Draw along top or bottom edge to snap straight lines."
      >
        <svg
          width={ruler.length}
          height={68}
          className="pointer-events-none block h-full w-full"
        >
          {ticks}
        </svg>

        {/* Angle readout & quick controls in bottom band */}
        <div className="pointer-events-none absolute inset-x-0 bottom-1.5 flex items-center justify-center gap-2">
          <span className="font-mono-tabular text-[11px] font-semibold opacity-80">
            {ruler.angle.toFixed(0)}°
          </span>
        </div>
      </div>

      {/* Rotate Handle (Right end) */}
      <button
        type="button"
        onPointerDown={handleRotatePointerDown}
        title="Drag to rotate ruler"
        aria-label="Rotate ruler"
        className="absolute -right-5 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border border-sky-500/40 bg-slate-900 text-white shadow-md hover:bg-sky-600 active:cursor-grabbing"
      >
        <RotateCw className="h-4 w-4" />
      </button>

      {/* Close Ruler Button (Left end) */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        title="Hide ruler"
        aria-label="Hide ruler"
        className="absolute -left-4 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300/40 bg-slate-900/90 text-white shadow hover:bg-rose-600"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
