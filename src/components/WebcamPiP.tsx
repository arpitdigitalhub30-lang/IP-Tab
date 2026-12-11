import React, { useEffect, useRef, useState } from 'react';
import { Camera, Circle, EyeOff, Maximize2, Square } from 'lucide-react';

interface WebcamPiPProps {
  stream: MediaStream | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  liveMode?: boolean;
}

const SIZES = [132, 184, 240];

export const WebcamPiP: React.FC<WebcamPiPProps> = ({
  stream,
  videoRef,
  liveMode = false,
}) => {
  const [shape, setShape] = useState<'circle' | 'rounded'>('circle');
  const [sizeIdx, setSizeIdx] = useState<number>(0);
  const [hidden, setHidden] = useState<boolean>(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? window.innerWidth - 110 : 1120,
    y: typeof window !== 'undefined' ? window.innerHeight - 150 : 620,
  }));

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (stream) {
      vid.srcObject = stream;
      vid.play().catch(() => {
        // Autoplay handled by muted attribute
      });
    } else {
      vid.srcObject = null;
    }
  }, [stream, videoRef, hidden]);

  if (!stream) return null;

  const size = SIZES[sizeIdx];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const nx = dragRef.current.origX + (e.clientX - dragRef.current.startX);
    const ny = dragRef.current.origY + (e.clientY - dragRef.current.startY);
    const pad = hidden ? 28 : size / 2 + 8;
    setPos({
      x: Math.max(pad, Math.min(window.innerWidth - pad, nx)),
      y: Math.max(pad, Math.min(window.innerHeight - pad, ny)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      e.stopPropagation();
      dragRef.current = null;
    }
  };

  if (hidden) {
    return (
      <div
        style={{
          left: pos.x,
          top: pos.y,
          transform: 'translate(-50%, -50%)',
          touchAction: 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="fixed z-40"
      >
        {/* Keep video mounted offscreen so canvas compositor still gets frames if desired */}
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className="pointer-events-none fixed -left-[9999px] h-1 w-1 opacity-0"
        />
        <button
          type="button"
          onClick={() => setHidden(false)}
          title="Show Face-Cam preview"
          className={`flex items-center gap-1.5 rounded-full border border-white/20 bg-slate-900/90 text-xs font-semibold text-white shadow-xl backdrop-blur transition-opacity ${
            liveMode
              ? 'h-8 w-8 justify-center opacity-40 hover:opacity-100'
              : 'h-11 px-3.5'
          }`}
        >
          <Camera className="h-4 w-4 text-sky-400" />
          {!liveMode && <span>Show Cam</span>}
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        left: pos.x,
        top: pos.y,
        width: size,
        height: shape === 'circle' ? size : Math.round(size * 0.72),
        transform: 'translate(-50%, -50%)',
        touchAction: 'none',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`group fixed z-40 cursor-grab select-none overflow-hidden border-2 border-white/80 bg-slate-950 shadow-2xl active:cursor-grabbing ${
        shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
      }`}
    >
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        className="pointer-events-none h-full w-full -scale-x-100 object-cover"
      />

      {/* Quick Overlay Controls on Hover / Tap (strictly hidden until hover in Live Mode) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-2 flex items-center justify-center gap-1 transition-opacity ${
          liveMode
            ? 'opacity-0 group-hover:opacity-100'
            : 'opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => setShape((s) => (s === 'circle' ? 'rounded' : 'circle'))}
          title={shape === 'circle' ? 'Switch to rounded rectangle' : 'Switch to circle'}
          aria-label="Toggle camera shape"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-900"
        >
          {shape === 'circle' ? (
            <Square className="h-3.5 w-3.5" />
          ) : (
            <Circle className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setSizeIdx((idx) => (idx + 1) % SIZES.length)}
          title="Resize Face-Cam"
          aria-label="Resize camera"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-900"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setHidden(true)}
          title="Hide Face-Cam preview"
          aria-label="Hide camera"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-rose-600"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
