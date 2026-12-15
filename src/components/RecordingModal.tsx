import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Camera,
  Headphones,
  Mic,
  MicOff,
  Monitor,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Video,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import {
  VOICE_FILTERS,
  type RecordingConfig,
  type SetupModalMode,
  type VideoAspectRatio,
  type VoiceFilterId,
} from '../types/board';
import {
  buildMicConstraints,
  classifyAudioInputs,
  VoiceAudioProcessor,
  type ClassifiedMicDevice,
} from '../utils/audioProcessor';

interface RecordingModalProps {
  open: boolean;
  mode: SetupModalMode;
  config: RecordingConfig;
  supportsDisplayMedia: boolean;
  error: string | null;
  onChangeConfig: (next: RecordingConfig) => void;
  onClose: () => void;
  onStart: () => void;
}

const METER_SEGMENTS = 20;

function getFilterIcon(id: VoiceFilterId) {
  switch (id) {
    case 'original':
      return <Mic className="h-4 w-4" />;
    case 'clear-vocals':
      return <Sparkles className="h-4 w-4" />;
    case 'studio-mic':
      return <Radio className="h-4 w-4" />;
    case 'sound-sharpener':
      return <SlidersHorizontal className="h-4 w-4" />;
    case 'deep-clear':
      return <Volume2 className="h-4 w-4" />;
    case 'bass-mic':
      return <AudioLines className="h-4 w-4" />;
    case 'live-stage':
      return <Waves className="h-4 w-4" />;
    case 'echo':
      return <Headphones className="h-4 w-4" />;
  }
}

export const RecordingModal: React.FC<RecordingModalProps> = ({
  open,
  mode,
  config,
  supportsDisplayMedia,
  error,
  onChangeConfig,
  onClose,
  onStart,
}) => {
  const [devices, setDevices] = useState<ClassifiedMicDevice[]>([]);
  const [isTestingMic, setIsTestingMic] = useState<boolean>(false);
  const [monitorHeadphones, setMonitorHeadphones] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [isDetectingDevices, setIsDetectingDevices] = useState<boolean>(false);

  const testStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<VoiceAudioProcessor | null>(null);
  const meterRafRef = useRef<number | null>(null);

  const stopMicTest = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.dispose();
      processorRef.current = null;
    }
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((t) => t.stop());
      testStreamRef.current = null;
    }
    setIsTestingMic(false);
    setMicLevel(0);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== 'function'
    ) {
      return [];
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const classified = classifyAudioInputs(list);
      setDevices(classified);
      return classified;
    } catch {
      return [];
    }
  }, []);

  // Enumerate connected mics whenever modal opens and on hardware plug/unplug
  useEffect(() => {
    if (!open) {
      stopMicTest();
      setMicError(null);
      return;
    }

    refreshDevices();
    const md = navigator.mediaDevices;
    const onDeviceChange = () => {
      refreshDevices();
    };
    md?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      md?.removeEventListener?.('devicechange', onDeviceChange);
      stopMicTest();
    };
  }, [open, refreshDevices, stopMicTest]);

  // Live update DSP processor when filter/enhancements/monitor change during Test Mic
  useEffect(() => {
    if (!processorRef.current) return;
    processorRef.current.updateOptions({
      noiseReduction: config.noiseReduction,
      voiceClarityBoost: config.voiceClarityBoost,
      voiceFilter: config.voiceFilter,
    });
    processorRef.current.setMonitorEnabled(monitorHeadphones);
  }, [
    config.noiseReduction,
    config.voiceClarityBoost,
    config.voiceFilter,
    monitorHeadphones,
  ]);

  const startMicTest = useCallback(
    async (overrideConfig?: RecordingConfig) => {
      const activeCfg = overrideConfig ?? config;
      stopMicTest();
      setMicError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setMicError(
          'Microphone API unavailable in this preview. Open in a direct browser tab or allow Microphone access.'
        );
        return;
      }

      try {
        const audioConstraints = buildMicConstraints({
          micDeviceId: activeCfg.micDeviceId,
          noiseReduction: activeCfg.noiseReduction,
          echoCancellation: activeCfg.echoCancellation,
          voiceClarityBoost: activeCfg.voiceClarityBoost,
        });

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        testStreamRef.current = stream;

        // Refresh device labels now that mic permission has been granted
        const updatedList = await refreshDevices();
        const activeTrack = stream.getAudioTracks()[0];
        const trackDeviceId = activeTrack?.getSettings?.().deviceId;
        if (trackDeviceId && updatedList.length > 0) {
          const matched = updatedList.find((d) => d.deviceId === trackDeviceId);
          if (matched && !activeCfg.micDeviceId) {
            onChangeConfig({
              ...activeCfg,
              micDeviceId: matched.deviceId,
              micGroup: matched.group,
              micLabel: matched.group === 'external' ? 'Ext Mic' : 'Phone Mic',
            });
          }
        }

        const processor = new VoiceAudioProcessor(stream, {
          noiseReduction: activeCfg.noiseReduction,
          voiceClarityBoost: activeCfg.voiceClarityBoost,
          voiceFilter: activeCfg.voiceFilter,
        });
        await processor.resume();
        processor.setMonitorEnabled(monitorHeadphones);
        processorRef.current = processor;
        setIsTestingMic(true);

        const tick = () => {
          if (!processorRef.current) return;
          setMicLevel(processorRef.current.getLevel());
          meterRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch (err) {
        stopMicTest();
        const msg =
          (err as Error)?.message ||
          'Microphone access blocked. Allow Microphone permission in Browser/App Settings.';
        setMicError(msg);
      }
    },
    [config, monitorHeadphones, onChangeConfig, refreshDevices, stopMicTest]
  );

  // Request quick permission to reveal full USB/Bluetooth/Collar mic names
  const handleDetectExternalMics = async () => {
    setIsDetectingDevices(true);
    setMicError(null);
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        temp.getTracks().forEach((t) => t.stop());
      }
      await refreshDevices();
    } catch {
      setMicError('Allow Microphone permission to list connected built-in & external mics.');
    } finally {
      setIsDetectingDevices(false);
    }
  };

  if (!open) return null;

  const builtinMics = devices.filter((d) => d.group === 'builtin');
  const externalMics = devices.filter((d) => d.group === 'external');
  const visibleGroupMics = config.micGroup === 'external' ? externalMics : builtinMics;

  const canStart =
    mode === 'live' || config.recordBoard || config.recordAudio || config.includeWebcam;

  const handleSelectAspectRatio = (aspectRatio: VideoAspectRatio) => {
    onChangeConfig({ ...config, aspectRatio });
  };

  const handleSelectMicGroup = (group: 'builtin' | 'external') => {
    const groupDevices = group === 'external' ? externalMics : builtinMics;
    const first = groupDevices[0];
    const nextConfig: RecordingConfig = {
      ...config,
      micGroup: group,
      micDeviceId: first ? first.deviceId : '',
      micLabel: group === 'external' ? 'Ext Mic' : 'Phone Mic',
    };
    onChangeConfig(nextConfig);
    if (isTestingMic) {
      startMicTest(nextConfig);
    }
  };

  const handleSelectDeviceId = (deviceId: string) => {
    const found = devices.find((d) => d.deviceId === deviceId);
    const nextConfig: RecordingConfig = {
      ...config,
      micDeviceId: deviceId,
      micGroup: found ? found.group : config.micGroup,
      micLabel: found
        ? found.group === 'external'
          ? 'Ext Mic'
          : 'Phone Mic'
        : config.micLabel,
    };
    onChangeConfig(nextConfig);
    if (isTestingMic) {
      startMicTest(nextConfig);
    }
  };

  const handleConfirmStart = () => {
    stopMicTest();
    onStart();
  };

  const handleCloseModal = () => {
    stopMicTest();
    onClose();
  };

  const activeSegments = Math.round(micLevel * METER_SEGMENTS);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      style={{ zIndex: 10000 }}
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        style={{ maxHeight: 'calc(var(--app-height, 100vh) * 0.92)' }}
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-900 text-white shadow-2xl"
      >
        {/* Sticky Studio Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                mode === 'live'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-rose-500/15 text-rose-400'
              }`}
            >
              {mode === 'live' ? (
                <Radio className="h-5 w-5" />
              ) : (
                <Video className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">
                {mode === 'live' ? 'Live Stream Setup' : 'Pre-Recording Studio Setup'}
              </h2>
              <p className="text-xs text-slate-400">
                {mode === 'live'
                  ? 'Set your broadcast aspect ratio, microphone, and studio voice filter.'
                  : 'Configure video framing, microphone source, noise reduction, and voice filter.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close setup modal"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="no-scrollbar flex-1 space-y-5 overflow-y-auto p-5">
          {/* 1. Video Aspect Ratio Selection (16:9 vs 9:16) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-slate-300">
                1. Video Aspect Ratio
              </h3>
              <span className="font-mono-tabular text-[11px] text-slate-400">
                {config.aspectRatio === '9:16' ? '1080 × 1920 Portrait' : '1920 × 1080 Landscape'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {/* 16:9 Landscape Card */}
              <button
                type="button"
                onClick={() => handleSelectAspectRatio('16:9')}
                className={`flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all ${
                  config.aspectRatio === '16:9'
                    ? 'border-sky-400 bg-sky-500/15 ring-2 ring-sky-400/35'
                    : 'border-white/10 bg-slate-950/60 hover:border-white/25 hover:bg-slate-950'
                }`}
              >
                <div
                  className={`flex h-11 w-14 shrink-0 items-center justify-center rounded-lg border-2 ${
                    config.aspectRatio === '16:9'
                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                      : 'border-slate-600 bg-slate-900 text-slate-400'
                  }`}
                >
                  <span className="font-mono-tabular text-[11px] font-bold">16:9</span>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">16:9 Landscape</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    YouTube Video · Laptop · Panel
                  </div>
                </div>
              </button>

              {/* 9:16 Portrait Card */}
              <button
                type="button"
                onClick={() => handleSelectAspectRatio('9:16')}
                className={`flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all ${
                  config.aspectRatio === '9:16'
                    ? 'border-sky-400 bg-sky-500/15 ring-2 ring-sky-400/35'
                    : 'border-white/10 bg-slate-950/60 hover:border-white/25 hover:bg-slate-950'
                }`}
              >
                <div
                  className={`flex h-12 w-8 shrink-0 items-center justify-center rounded-lg border-2 ${
                    config.aspectRatio === '9:16'
                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                      : 'border-slate-600 bg-slate-900 text-slate-400'
                  }`}
                >
                  <span className="font-mono-tabular text-[10px] font-bold">9:16</span>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">9:16 Portrait</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    YouTube Shorts · Reels · Vertical Mobile
                  </div>
                </div>
              </button>
            </div>

            {config.aspectRatio === '9:16' && (
              <p className="rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-[11px] leading-relaxed text-sky-200">
                A clean 9:16 portrait safe-zone guide will appear on your whiteboard and export in
                true vertical 1080×1920 without stretching.
              </p>
            )}
          </section>

          {/* Capture Options Strip (Board / Screen, Mic Audio, Face-Cam PiP) */}
          <section className="space-y-2.5 rounded-xl border border-white/10 bg-slate-950/60 p-3.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {mode === 'record' && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeConfig({ ...config, recordBoard: !config.recordBoard })
                  }
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    config.recordBoard
                      ? 'border-sky-400/50 bg-sky-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-400'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold">
                    <Monitor className="h-4 w-4 shrink-0" />
                    <span>Board Video</span>
                  </span>
                  <span className="font-mono-tabular text-[10px] font-bold">
                    {config.recordBoard ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onChangeConfig({ ...config, recordAudio: !config.recordAudio })
                }
                className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  config.recordAudio
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                    : 'border-white/10 bg-white/5 text-slate-400'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  {config.recordAudio ? (
                    <Mic className="h-4 w-4 shrink-0" />
                  ) : (
                    <MicOff className="h-4 w-4 shrink-0" />
                  )}
                  <span>Microphone</span>
                </span>
                <span className="font-mono-tabular text-[10px] font-bold">
                  {config.recordAudio ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChangeConfig({ ...config, includeWebcam: !config.includeWebcam })
                }
                className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  config.includeWebcam
                    ? 'border-violet-400/50 bg-violet-500/15 text-white'
                    : 'border-white/10 bg-white/5 text-slate-400'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Camera className="h-4 w-4 shrink-0" />
                  <span>Face-Cam PiP</span>
                </span>
                <span className="font-mono-tabular text-[10px] font-bold">
                  {config.includeWebcam ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {mode === 'record' && config.recordBoard && supportsDisplayMedia && (
              <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2.5">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ ...config, captureSource: 'canvas' })}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    config.captureSource === 'canvas'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Direct Board Canvas (Exact {config.aspectRatio})
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ ...config, captureSource: 'screen' })}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    config.captureSource === 'screen'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Full Screen / Tab Capture
                </button>
              </div>
            )}
          </section>

          {/* 2. Microphone Source Selector + Live Level Meter & Test Mic */}
          <section className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-slate-300">
                2. Microphone Source
              </h3>
              <button
                type="button"
                disabled={isDetectingDevices}
                onClick={handleDetectExternalMics}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/15 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isDetectingDevices ? 'animate-spin' : ''}`}
                />
                <span>Detect Mics</span>
              </button>
            </div>

            {/* Mobile Phone / Built-in Mic vs External Mic */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectMicGroup('builtin')}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                  config.micGroup === 'builtin'
                    ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/50'
                    : 'border-white/10 bg-slate-900/80 hover:border-white/25'
                }`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sky-300">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    Mobile Phone / Built-in Mic
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    {builtinMics.length > 0
                      ? `${builtinMics.length} internal mic detected`
                      : 'Default internal microphone'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMicGroup('external')}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                  config.micGroup === 'external'
                    ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/50'
                    : 'border-white/10 bg-slate-900/80 hover:border-white/25'
                }`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-emerald-300">
                  <Headphones className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">External Mic</div>
                  <div className="truncate text-[11px] text-slate-400">
                    {externalMics.length > 0
                      ? `${externalMics.length} external mic detected`
                      : 'Collar, USB-C, or Bluetooth mic'}
                  </div>
                </div>
              </button>
            </div>

            {/* Specific Device Dropdown (when devices are enumerated) */}
            <div className="space-y-1.5">
              <label
                htmlFor="sanviboard-mic-select"
                className="block text-[11px] font-medium text-slate-400"
              >
                Selected Audio Input Device
              </label>
              {visibleGroupMics.length > 0 ? (
                <select
                  id="sanviboard-mic-select"
                  value={
                    visibleGroupMics.some((d) => d.deviceId === config.micDeviceId)
                      ? config.micDeviceId
                      : visibleGroupMics[0].deviceId
                  }
                  onChange={(e) => handleSelectDeviceId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-white/15 bg-slate-900 px-3 text-xs font-medium text-white outline-none focus:border-sky-400"
                >
                  {visibleGroupMics.map((dev) => (
                    <option key={dev.deviceId || dev.label} value={dev.deviceId}>
                      {dev.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-[11px] text-slate-400">
                  {config.micGroup === 'external'
                    ? 'No external mic named yet — connect your collar/USB-C/Bluetooth mic and tap "Detect Mics" or "Test Mic".'
                    : 'Using system default built-in microphone.'}
                </div>
              )}
            </div>

            {/* Live Audio Level Meter Bar + Test Mic Toggle */}
            <div className="space-y-2 rounded-xl border border-white/10 bg-slate-900/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isTestingMic) {
                        stopMicTest();
                      } else {
                        startMicTest();
                      }
                    }}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                      isTestingMic
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : 'bg-sky-600 text-white hover:bg-sky-500'
                    }`}
                  >
                    {isTestingMic ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span>Stop Test</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" />
                        <span>Test Mic</span>
                      </>
                    )}
                  </button>

                  {isTestingMic && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={monitorHeadphones}
                        onChange={(e) => setMonitorHeadphones(e.target.checked)}
                        className="h-3.5 w-3.5 accent-sky-500"
                      />
                      <span>Hear in headphones</span>
                    </label>
                  )}
                </div>

                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {isTestingMic ? `Input ${Math.round(micLevel * 100)}%` : 'Speak to verify mic'}
                </span>
              </div>

              {/* 20-Segment Real-Time VU Meter */}
              <div
                aria-label="Live microphone audio level meter"
                className="flex h-3 w-full items-center gap-1"
              >
                {Array.from({ length: METER_SEGMENTS }).map((_, i) => {
                  const isLit = isTestingMic && i < activeSegments;
                  const segColor =
                    i >= 16
                      ? 'bg-rose-500'
                      : i >= 12
                      ? 'bg-amber-400'
                      : 'bg-emerald-400';
                  return (
                    <span
                      key={i}
                      className={`h-full flex-1 rounded-xs transition-colors duration-75 ${
                        isLit ? segColor : 'bg-white/10'
                      }`}
                    />
                  );
                })}
              </div>

              {micError && (
                <p className="text-[11px] font-medium text-rose-300">{micError}</p>
              )}
            </div>
          </section>

          {/* 3. Audio Enhancement & Noise Reduction Controls */}
          <section className="space-y-2.5 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <h3 className="text-xs font-semibold tracking-wide text-slate-300">
              3. Audio Enhancement &amp; Noise Reduction
            </h3>

            <div className="divide-y divide-white/10">
              {/* Noise Reduction */}
              <div className="flex items-center justify-between gap-3 py-2.5 first:pt-1">
                <div>
                  <div className="text-xs font-semibold text-white">
                    Noise Reduction (Background Noise Kam Karein)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Noise suppression + 85Hz high-pass filter cuts fan, AC &amp; room hum
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.noiseReduction}
                  onClick={() =>
                    onChangeConfig({ ...config, noiseReduction: !config.noiseReduction })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    config.noiseReduction ? 'bg-sky-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      config.noiseReduction ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Echo Cancellation */}
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="text-xs font-semibold text-white">Echo Cancellation</div>
                  <div className="text-[11px] text-slate-400">
                    Prevents room echo and speaker bleed during explanations
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.echoCancellation}
                  onClick={() =>
                    onChangeConfig({ ...config, echoCancellation: !config.echoCancellation })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    config.echoCancellation ? 'bg-sky-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      config.echoCancellation ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Voice Clarity Boost */}
              <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <div>
                  <div className="text-xs font-semibold text-white">
                    Voice Clarity Boost (Auto Gain)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Auto gain + dynamics compressor keeps your voice steady &amp; loud
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.voiceClarityBoost}
                  onClick={() =>
                    onChangeConfig({
                      ...config,
                      voiceClarityBoost: !config.voiceClarityBoost,
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    config.voiceClarityBoost ? 'bg-sky-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      config.voiceClarityBoost ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* 4. Real-Time Voice Filters Grid (Web Audio API DSP) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-slate-300">
                4. Real-Time Voice Filters
              </h3>
              <span className="text-[11px] font-medium text-sky-400">
                {VOICE_FILTERS.find((f) => f.id === config.voiceFilter)?.label || 'Original'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {VOICE_FILTERS.map((preset) => {
                const isSelected = config.voiceFilter === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...config, voiceFilter: preset.id })}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all ${
                      isSelected
                        ? 'border-sky-400 bg-sky-500/20 text-white shadow-lg shadow-sky-500/10 ring-2 ring-sky-400/50'
                        : 'border-white/10 bg-slate-950/75 text-slate-200 hover:border-white/25 hover:bg-slate-950'
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                        isSelected
                          ? 'bg-sky-500 text-white'
                          : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {getFilterIcon(preset.id)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">
                        {preset.label}
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                        {preset.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-200">
              {error}
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-slate-950/80 px-5 py-3.5">
          <div className="hidden text-xs text-slate-400 sm:block">
            {config.aspectRatio} · {config.micLabel} ·{' '}
            {VOICE_FILTERS.find((f) => f.id === config.voiceFilter)?.label}
          </div>
          <div className="flex w-full items-center justify-end gap-2.5 sm:w-auto">
            <button
              type="button"
              onClick={handleCloseModal}
              className="h-11 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canStart}
              onClick={handleConfirmStart}
              className={`flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white shadow-lg transition-colors disabled:opacity-40 ${
                mode === 'live'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              {mode === 'live' ? (
                <>
                  <Radio className="h-4 w-4" />
                  <span>Enter Live Mode</span>
                </>
              ) : (
                <>
                  <Video className="h-4 w-4" />
                  <span>Start Recording</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
