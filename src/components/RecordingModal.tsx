import React from 'react';
import { Camera, Mic, Monitor, Video, X } from 'lucide-react';
import type { RecordingConfig } from '../types/board';

interface RecordingModalProps {
  open: boolean;
  config: RecordingConfig;
  supportsDisplayMedia: boolean;
  error: string | null;
  onChangeConfig: (next: RecordingConfig) => void;
  onClose: () => void;
  onStart: () => void;
}

export const RecordingModal: React.FC<RecordingModalProps> = ({
  open,
  config,
  supportsDisplayMedia,
  error,
  onChangeConfig,
  onClose,
  onStart,
}) => {
  if (!open) return null;

  const canStart = config.recordBoard || config.recordAudio || config.includeWebcam;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Recording Setup
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Choose what to capture before starting your lecture video.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recording setup"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {/* Toggle 1: Record Board / Screen */}
          <div className="rounded-xl border border-slate-200 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                  <Monitor className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Record Board / Screen
                  </div>
                  <div className="text-xs text-slate-500">
                    Capture your whiteboard &amp; split-screen teaching area
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.recordBoard}
                onClick={() =>
                  onChangeConfig({ ...config, recordBoard: !config.recordBoard })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  config.recordBoard ? 'bg-sky-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    config.recordBoard ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {config.recordBoard && supportsDisplayMedia && (
              <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ ...config, captureSource: 'screen' })}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    config.captureSource === 'screen'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Full Screen / Tab
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ ...config, captureSource: 'canvas' })}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    config.captureSource === 'canvas'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Direct Board Canvas
                </button>
              </div>
            )}
          </div>

          {/* Toggle 2: Record Microphone Audio */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <Mic className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Record Microphone Audio
                </div>
                <div className="text-xs text-slate-500">
                  Clear voice narration alongside your writing
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.recordAudio}
              onClick={() =>
                onChangeConfig({ ...config, recordAudio: !config.recordAudio })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                config.recordAudio ? 'bg-sky-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  config.recordAudio ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Toggle 3: Include Webcam (Face-Cam PiP) */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                <Camera className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Include Webcam (Face-Cam PiP)
                </div>
                <div className="text-xs text-slate-500">
                  Floating draggable camera bubble on screen
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.includeWebcam}
              onClick={() =>
                onChangeConfig({ ...config, includeWebcam: !config.includeWebcam })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                config.includeWebcam ? 'bg-sky-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  config.includeWebcam ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canStart}
            onClick={onStart}
            className="flex h-11 items-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-rose-500 disabled:opacity-40"
          >
            <Video className="h-4 w-4" />
            <span>Start Recording</span>
          </button>
        </div>
      </div>
    </div>
  );
};
