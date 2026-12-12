import React, { useState } from 'react';
import { ChevronDown, Mic, MicOff, Pause, Play, Square } from 'lucide-react';
import { VOICE_FILTERS, type VideoAspectRatio, type VoiceFilterId } from '../types/board';

interface RecordingIndicatorProps {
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
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);

  if (!isRecording) return null;

  const activeFilterLabel =
    VOICE_FILTERS.find((f) => f.id === voiceFilter)?.label || 'Original';

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      style={{ zIndex: 9995 }}
      className="fixed right-3 top-12 z-[9995] flex flex-col items-end gap-1.5 select-none"
    >
      {/* Main REC Timer & Controls Bar */}
      <div className="flex items-center gap-2 rounded-full border border-white/15 bg-slate-900/92 px-3 py-1.5 text-white shadow-xl backdrop-blur-md">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            isPaused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
          }`}
        />
        <span className="font-mono-tabular text-xs font-semibold tracking-tight">
          {isPaused ? 'PAUSED' : 'REC'} {formatTimer(elapsedSeconds)}
        </span>
        <span className="font-mono-tabular text-[10px] font-medium text-slate-400">
          {aspectRatio}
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
          onClick={() => {
            setFilterMenuOpen(false);
            onStop();
          }}
          title="Stop and save recording"
          aria-label="Stop recording"
          className="flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
        >
          <Square className="h-3 w-3 fill-current" />
          <span>Stop</span>
        </button>
      </div>

      {/* Tiny Floating In-Session Mic & Filter Pill */}
      {recordAudio && (
        <div className="relative flex flex-col items-end">
          <div className="flex items-center overflow-hidden rounded-full border border-white/15 bg-slate-900/90 text-white shadow-lg backdrop-blur-md">
            {/* One-tap Mute / Unmute */}
            <button
              type="button"
              onClick={onToggleMute}
              title={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`flex h-8 items-center gap-1.5 px-2.5 text-[11px] font-semibold transition-colors ${
                isMicMuted
                  ? 'bg-rose-600/90 text-white hover:bg-rose-500'
                  : 'text-emerald-300 hover:bg-white/10'
              }`}
            >
              {isMicMuted ? (
                <MicOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Mic className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {isMicMuted ? 'Muted' : micLabel}
              </span>
            </button>

            <div className="h-4 w-px bg-white/15" />

            {/* One-tap Voice Filter Switcher */}
            <button
              type="button"
              onClick={() => setFilterMenuOpen((prev) => !prev)}
              title="Switch real-time voice filter"
              aria-expanded={filterMenuOpen}
              className="flex h-8 items-center gap-1 px-2.5 text-[11px] font-semibold text-sky-300 transition-colors hover:bg-white/10 hover:text-sky-200 whitespace-nowrap"
            >
              <span>{activeFilterLabel}</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${
                  filterMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {/* Quick Live Voice Filter Switcher Popover */}
          {filterMenuOpen && (
            <div className="mt-1.5 grid w-64 grid-cols-2 gap-1.5 rounded-xl border border-white/15 bg-slate-900/95 p-2 shadow-2xl backdrop-blur-xl">
              {VOICE_FILTERS.map((preset) => {
                const isSelected = voiceFilter === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onChangeVoiceFilter(preset.id);
                      setFilterMenuOpen(false);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? 'border-sky-400 bg-sky-500/20 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="truncate">{preset.label}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
