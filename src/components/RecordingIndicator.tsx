import React from 'react';
import { Pause, Play, Square } from 'lucide-react';

interface RecordingIndicatorProps {
  isRecording: boolean;
  isPaused: boolean;
  elapsedSeconds: number;
  onTogglePause: () => void;
  onStop: () => void;
}

function formatTimer(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const RecordingIndicator: React.FC<RecordingIndicatorProps> = ({
  isRecording,
  isPaused,
  elapsedSeconds,
  onTogglePause,
  onStop,
}) => {
  if (!isRecording) return null;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed right-3 top-3 z-50 flex items-center gap-2 rounded-full border border-white/15 bg-slate-900/90 px-3 py-1.5 text-white shadow-xl backdrop-blur-md select-none"
    >
      {/* Live recording indicator dot (real live capture state) */}
      <span
        className={`h-2.5 w-2.5 rounded-full ${
          isPaused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
        }`}
      />
      <span className="font-mono-tabular text-xs font-semibold tracking-tight">
        {isPaused ? 'PAUSED' : 'REC'} {formatTimer(elapsedSeconds)}
      </span>

      <div className="mx-0.5 h-4 w-px bg-white/15" />

      <button
        type="button"
        onClick={onTogglePause}
        title={isPaused ? 'Resume recording' : 'Pause recording'}
        aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
        className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
      >
        {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
      </button>

      <button
        type="button"
        onClick={onStop}
        title="Stop and save recording"
        aria-label="Stop recording"
        className="flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
      >
        <Square className="h-3 w-3 fill-current" />
        <span>Stop</span>
      </button>
    </div>
  );
};
