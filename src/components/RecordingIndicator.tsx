import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Pause, Play, Square } from 'lucide-react';
import { VOICE_FILTERS, type VideoAspectRatio, type VoiceFilterId } from '../types/board';

export interface RecordingIndicatorProps {
  isRecording: boolean;
  isPaused: boolean;
  elapsedSeconds: number;
  aspectRatio: VideoAspectRatio;
  recordAudio: boolean;
  micLabel: string;
  voiceFilter: VoiceFilterId;
  isMicMuted: boolean;
  onToggleMute: () => void;
  onChangeVoiceFilter: (filter: VoiceFilterId) => void;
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
  aspectRatio,
  recordAudio,
  micLabel,
  voiceFilter,
  isMicMuted,
  onToggleMute,
  onChangeVoiceFilter,
  onTogglePause,
  onStop,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isRecording) {
      setPopoverOpen(false);
    }
  }, [isRecording]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [popoverOpen]);

  if (!isRecording) return null;

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => e.stopPropagation()}
      className="relative shrink-0 select-none"
    >
      {/* Compact Popover Anchored Directly Above the Red Pill */}
      {popoverOpen && (
        <div
          style={{ zIndex: 9996 }}
          className="absolute bottom-full right-0 z-[9996] mb-2.5 w-60 rounded-2xl border border-white/15 bg-[#0B132B]/96 p-2.5 text-white shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-2 flex items-center justify-between px-1 text-[11px] text-slate-300">
            <span className="font-mono-tabular font-semibold text-white">
              {isPaused ? 'PAUSED' : 'REC'} · {formatTimer(elapsedSeconds)}
            </span>
            <span className="font-mono-tabular rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
              {aspectRatio}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            {/* Pause / Resume */}
            <button
              type="button"
              onClick={onTogglePause}
              className="flex h-10 w-full items-center justify-between rounded-xl bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/15 active:scale-[0.98]"
            >
              <span className="flex items-center gap-2">
                {isPaused ? (
                  <Play className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Pause className="h-4 w-4 text-amber-300" />
                )}
                <span>{isPaused ? 'Resume Recording' : 'Pause Recording'}</span>
              </span>
            </button>

            {/* Mic Mute / Unmute + Quick Voice Filter */}
            {recordAudio && (
              <>
                <button
                  type="button"
                  onClick={onToggleMute}
                  className={`flex h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold transition-colors active:scale-[0.98] ${
                    isMicMuted
                      ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/35'
                      : 'bg-white/10 text-emerald-300 hover:bg-white/15'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {isMicMuted ? (
                      <MicOff className="h-4 w-4 shrink-0" />
                    ) : (
                      <Mic className="h-4 w-4 shrink-0" />
                    )}
                    <span>{isMicMuted ? 'Mic Muted (Tap to Unmute)' : `Mic Mute (${micLabel})`}</span>
                  </span>
                </button>

                <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
                  <label
                    htmlFor="sanvi-live-voice-filter"
                    className="mb-1 block text-[10px] font-medium text-slate-400"
                  >
                    Voice Filter
                  </label>
                  <select
                    id="sanvi-live-voice-filter"
                    value={voiceFilter}
                    onChange={(e) => onChangeVoiceFilter(e.target.value as VoiceFilterId)}
                    className="h-8 w-full rounded-lg border border-white/10 bg-slate-900 px-2 text-xs font-semibold text-sky-200 outline-none focus:border-sky-400"
                  >
                    {VOICE_FILTERS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Stop & Save */}
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                onStop();
              }}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white shadow-md transition-colors hover:bg-rose-500 active:scale-[0.98]"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop &amp; Save</span>
            </button>
          </div>
        </div>
      )}

      {/* Sleek Compact Red Recording Pill */}
      <button
        type="button"
        onClick={() => setPopoverOpen((prev) => !prev)}
        aria-expanded={popoverOpen}
        aria-label="Recording controls"
        title="Tap for Pause, Mic Mute, and Stop & Save"
        className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-white shadow-lg transition-all active:scale-95 whitespace-nowrap ${
          isPaused
            ? 'bg-amber-600 ring-2 ring-amber-300/60 hover:bg-amber-500'
            : 'bg-rose-600 ring-2 ring-rose-300/60 hover:bg-rose-500'
        }`}
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${
            isPaused ? 'bg-white' : 'animate-pulse bg-white'
          }`}
        />
        <span className="font-mono-tabular tracking-tight">
          {isPaused ? 'PAUSED' : 'REC'} {formatTimer(elapsedSeconds)}
        </span>
        {recordAudio && isMicMuted && (
          <MicOff className="ml-0.5 h-3.5 w-3.5 shrink-0 text-amber-200" />
        )}
      </button>
    </div>
  );
};
