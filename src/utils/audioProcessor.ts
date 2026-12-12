import type { VoiceFilterId } from '../types/board';

export interface AudioEnhancementOptions {
  noiseReduction: boolean;
  voiceClarityBoost: boolean;
  voiceFilter: VoiceFilterId;
}

export interface ClassifiedMicDevice {
  deviceId: string;
  label: string;
  shortLabel: string;
  group: 'builtin' | 'external';
}

const EXTERNAL_KEYWORDS = [
  'external',
  'usb',
  'bluetooth',
  'headset',
  'headphone',
  'earphone',
  'earbud',
  'airpod',
  'buds',
  'wired',
  'collar',
  'lavalier',
  'lav',
  'boya',
  'rode',
  'fifine',
  'shure',
  'blue yeti',
  'yeti',
  'samson',
  'maono',
  'dji',
  'hollyland',
  'wireless',
  'hands-free',
  'handsfree',
  'dongle',
  'line in',
  'aux',
  'jack',
  'webcam',
  'camera',
];

const BUILTIN_KEYWORDS = [
  'built-in',
  'builtin',
  'internal',
  'phone',
  'mobile',
  'speakerphone',
  'microphone array',
  'realtek',
  'macbook',
  'android',
  'bottom',
  'front',
  'rear',
  'back',
  'default',
  'communications',
];

export function classifyAudioInputs(devices: MediaDeviceInfo[]): ClassifiedMicDevice[] {
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const result: ClassifiedMicDevice[] = [];
  let builtinCount = 0;
  let externalCount = 0;

  for (const device of inputs) {
    const rawLabel = (device.label || '').trim();
    const lower = rawLabel.toLowerCase();

    const matchesExternal = EXTERNAL_KEYWORDS.some((kw) => lower.includes(kw));
    const matchesBuiltin = BUILTIN_KEYWORDS.some((kw) => lower.includes(kw));

    let group: 'builtin' | 'external' = 'builtin';
    if (matchesExternal) {
      group = 'external';
    } else if (matchesBuiltin || device.deviceId === 'default' || device.deviceId === 'communications') {
      group = 'builtin';
    } else if (builtinCount > 0 && rawLabel.length > 0) {
      // Secondary labeled mic not matching built-in is typically an external mic
      group = 'external';
    }

    if (group === 'external') {
      externalCount += 1;
    } else {
      builtinCount += 1;
    }

    const displayLabel =
      rawLabel ||
      (group === 'external'
        ? `External Microphone ${externalCount}`
        : device.deviceId === 'default'
        ? 'Default Phone / Built-in Mic'
        : `Built-in Microphone ${builtinCount}`);

    const cleanedShort = rawLabel
      ? rawLabel
          .replace(/^default\s*-\s*/i, '')
          .replace(/^communications\s*-\s*/i, '')
          .replace(/\([^)]*\)/g, '')
          .trim()
      : '';

    const shortLabel =
      group === 'external'
        ? cleanedShort.slice(0, 18) || 'Ext Mic'
        : cleanedShort.slice(0, 18) || 'Phone Mic';

    result.push({
      deviceId: device.deviceId,
      label: displayLabel,
      shortLabel,
      group,
    });
  }

  return result;
}

/**
 * Generates a realistic, warm short classroom/auditorium impulse response buffer
 * for the "Live Stage" ConvolverNode without requiring external audio files.
 */
function createClassroomImpulse(ctx: AudioContext, durationSec = 0.34, decay = 3.2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const envelope = Math.pow(1 - t, decay);
      // One-pole low-pass filtered white noise for smooth, natural room tail
      const white = Math.random() * 2 - 1;
      prev = prev * 0.65 + white * 0.35;
      // Add subtle early reflections in the first 35ms
      const earlyBoost = i < sampleRate * 0.035 && i % 311 === 0 ? 0.55 : 0;
      channelData[i] = (prev + earlyBoost) * envelope * 0.6;
    }
  }

  return impulse;
}

/**
 * Real-time Web Audio API DSP chain for SanviBoard.
 * Supports live filter switching, noise reduction high-pass, clarity compressor,
 * mute/unmute, real-time level metering, and zero-interruption recording output.
 */
export class VoiceAudioProcessor {
  public readonly context: AudioContext;
  public readonly destination: MediaStreamAudioDestinationNode;
  public readonly analyser: AnalyserNode;

  private readonly source: MediaStreamAudioSourceNode;
  private readonly inputGain: GainNode;
  private readonly noiseHighPass: BiquadFilterNode;
  private readonly lowFilter: BiquadFilterNode;
  private readonly midFilter: BiquadFilterNode;
  private readonly presenceFilter: BiquadFilterNode;
  private readonly highFilter: BiquadFilterNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly dryGain: GainNode;
  private readonly stageConvolver: ConvolverNode;
  private readonly stageWetGain: GainNode;
  private readonly echoDelay: DelayNode;
  private readonly echoFeedback: GainNode;
  private readonly echoTone: BiquadFilterNode;
  private readonly echoWetGain: GainNode;
  private readonly masterGain: GainNode;
  private readonly monitorGain: GainNode;

  private readonly meterData: Uint8Array<ArrayBuffer>;
  private options: AudioEnhancementOptions;
  private muted = false;

  constructor(micStream: MediaStream, initialOptions: AudioEnhancementOptions) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.context = new AudioCtx();
    this.options = { ...initialOptions };

    this.source = this.context.createMediaStreamSource(micStream);
    this.inputGain = this.context.createGain();
    this.inputGain.gain.value = 1;

    // 1. Noise Reduction High-Pass Filter (85Hz cuts fan/AC/room rumble)
    this.noiseHighPass = this.context.createBiquadFilter();
    this.noiseHighPass.type = 'highpass';
    this.noiseHighPass.Q.value = 0.707;

    // 2. 4-Band Voice Sculpting EQ
    this.lowFilter = this.context.createBiquadFilter();
    this.lowFilter.type = 'lowshelf';
    this.lowFilter.frequency.value = 140;

    this.midFilter = this.context.createBiquadFilter();
    this.midFilter.type = 'peaking';
    this.midFilter.frequency.value = 320;
    this.midFilter.Q.value = 1.0;

    this.presenceFilter = this.context.createBiquadFilter();
    this.presenceFilter.type = 'peaking';
    this.presenceFilter.frequency.value = 3000;
    this.presenceFilter.Q.value = 1.1;

    this.highFilter = this.context.createBiquadFilter();
    this.highFilter.type = 'highshelf';
    this.highFilter.frequency.value = 6500;

    // 3. Voice Clarity Boost / Broadcast Dynamics Compressor
    this.compressor = this.context.createDynamicsCompressor();

    // 4. Parallel Dry / Live Stage Ambience / Light Hall Echo buses
    this.dryGain = this.context.createGain();
    this.dryGain.gain.value = 1;

    this.stageConvolver = this.context.createConvolver();
    this.stageConvolver.buffer = createClassroomImpulse(this.context);
    this.stageWetGain = this.context.createGain();
    this.stageWetGain.gain.value = 0;

    this.echoDelay = this.context.createDelay(1.0);
    this.echoDelay.delayTime.value = 0.22;
    this.echoFeedback = this.context.createGain();
    this.echoFeedback.gain.value = 0.24;
    this.echoTone = this.context.createBiquadFilter();
    this.echoTone.type = 'lowpass';
    this.echoTone.frequency.value = 3200;
    this.echoWetGain = this.context.createGain();
    this.echoWetGain.gain.value = 0;

    // 5. Master Output, Metering & Optional Headphone Monitor
    this.masterGain = this.context.createGain();
    this.masterGain.gain.value = 1;

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.72;
    this.meterData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));

    this.destination = this.context.createMediaStreamDestination();

    this.monitorGain = this.context.createGain();
    this.monitorGain.gain.value = 0;

    // Wire serial voice chain
    this.source.connect(this.inputGain);
    this.inputGain.connect(this.noiseHighPass);
    this.noiseHighPass.connect(this.lowFilter);
    this.lowFilter.connect(this.midFilter);
    this.midFilter.connect(this.presenceFilter);
    this.presenceFilter.connect(this.highFilter);
    this.highFilter.connect(this.compressor);

    // Dry bus
    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.masterGain);

    // Live Stage ambience bus
    this.compressor.connect(this.stageConvolver);
    this.stageConvolver.connect(this.stageWetGain);
    this.stageWetGain.connect(this.masterGain);

    // Light Hall Echo bus (with warm low-pass feedback loop)
    this.compressor.connect(this.echoDelay);
    this.echoDelay.connect(this.echoTone);
    this.echoTone.connect(this.echoFeedback);
    this.echoFeedback.connect(this.echoDelay);
    this.echoTone.connect(this.echoWetGain);
    this.echoWetGain.connect(this.masterGain);

    // Output taps
    this.masterGain.connect(this.analyser);
    this.masterGain.connect(this.destination);
    this.masterGain.connect(this.monitorGain);
    this.monitorGain.connect(this.context.destination);

    this.applySettings();
  }

  public addExtraAudioTracks(tracks: MediaStreamTrack[]): void {
    for (const track of tracks) {
      const extraSource = this.context.createMediaStreamSource(new MediaStream([track]));
      extraSource.connect(this.destination);
    }
  }

  public updateOptions(patch: Partial<AudioEnhancementOptions>): void {
    this.options = { ...this.options, ...patch };
    this.applySettings();
  }

  public setFilter(voiceFilter: VoiceFilterId): void {
    this.options = { ...this.options, voiceFilter };
    this.applySettings();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    const now = this.context.currentTime;
    this.inputGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.015);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMonitorEnabled(enabled: boolean): void {
    const now = this.context.currentTime;
    this.monitorGain.gain.setTargetAtTime(enabled ? 0.85 : 0, now, 0.02);
  }

  /** Returns normalized RMS audio level from 0..1 for real-time VU meter bar */
  public getLevel(): number {
    this.analyser.getByteTimeDomainData(this.meterData);
    let sumSq = 0;
    for (let i = 0; i < this.meterData.length; i++) {
      const normalized = (this.meterData[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / this.meterData.length);
    // Boost visual responsiveness for speaking voices
    return Math.min(1, rms * 3.8);
  }

  private applySettings(): void {
    const now = this.context.currentTime;
    const { noiseReduction, voiceClarityBoost, voiceFilter } = this.options;

    // Default neutral values
    let hpFreq = noiseReduction ? 85 : 18;
    let lowFreq = 140;
    let lowGain = 0;
    let midFreq = 320;
    let midGain = 0;
    let presFreq = 3000;
    let presGain = 0;
    let highFreq = 6500;
    let highGain = 0;
    let dry = 1.0;
    let stageWet = 0;
    let echoWet = 0;
    let echoFb = 0.24;
    let makeup = voiceClarityBoost ? 1.18 : 1.0;

    // Compressor baseline (gentle leveling if Voice Clarity Boost is on, bypassed-like if off)
    let compThreshold = voiceClarityBoost ? -24 : -4;
    let compKnee = voiceClarityBoost ? 24 : 6;
    let compRatio = voiceClarityBoost ? 3.5 : 1.2;
    let compAttack = 0.008;
    let compRelease = 0.18;

    switch (voiceFilter) {
      case 'original':
        // Clean natural voice (respects noiseReduction & clarityBoost toggles)
        break;
      case 'clear-vocals':
        // Vocal presence EQ boost around 2.5kHz-4kHz + low-end rumble cut
        hpFreq = Math.max(hpFreq, 105);
        lowFreq = 130;
        lowGain = -1.5;
        midFreq = 340;
        midGain = -2.0;
        presFreq = 3100;
        presGain = 5.5;
        highFreq = 6800;
        highGain = 2.0;
        makeup = voiceClarityBoost ? 1.24 : 1.1;
        break;
      case 'studio-mic':
        // Warm low-mid boost + broadcast compression
        hpFreq = Math.max(hpFreq, 75);
        lowFreq = 175;
        lowGain = 4.5;
        midFreq = 450;
        midGain = -1.0;
        presFreq = 3200;
        presGain = 3.2;
        highFreq = 8000;
        highGain = 2.2;
        compThreshold = -26;
        compKnee = 20;
        compRatio = 4.8;
        compAttack = 0.006;
        compRelease = 0.16;
        makeup = 1.32;
        break;
      case 'sound-sharpener':
        // Crisp high-frequency clarity boost for distant mobile mics
        hpFreq = Math.max(hpFreq, 120);
        lowFreq = 160;
        lowGain = -1.5;
        midFreq = 500;
        midGain = -1.5;
        presFreq = 3600;
        presGain = 5.0;
        highFreq = 6500;
        highGain = 6.5;
        compThreshold = -28;
        compRatio = 4.0;
        makeup = 1.28;
        break;
      case 'deep-clear':
        // Balanced bass warmth at 140Hz + crisp treble clarity
        hpFreq = Math.max(hpFreq, 65);
        lowFreq = 140;
        lowGain = 5.5;
        midFreq = 360;
        midGain = -1.5;
        presFreq = 4200;
        presGain = 4.0;
        highFreq = 7800;
        highGain = 3.0;
        makeup = voiceClarityBoost ? 1.22 : 1.08;
        break;
      case 'bass-mic':
        // Deeper, fuller voice tone
        hpFreq = Math.max(hpFreq, 55);
        lowFreq = 120;
        lowGain = 7.5;
        midFreq = 260;
        midGain = 3.0;
        presFreq = 2800;
        presGain = 1.0;
        highFreq = 6500;
        highGain = -1.5;
        makeup = voiceClarityBoost ? 1.15 : 1.02;
        break;
      case 'live-stage':
        // Subtle classroom/auditorium ambience
        hpFreq = Math.max(hpFreq, 90);
        presFreq = 3000;
        presGain = 2.5;
        highFreq = 7000;
        highGain = 1.5;
        dry = 0.88;
        stageWet = 0.36;
        makeup = voiceClarityBoost ? 1.18 : 1.06;
        break;
      case 'echo':
        // Light hall echo effect with low feedback
        hpFreq = Math.max(hpFreq, 90);
        presFreq = 3000;
        presGain = 2.0;
        dry = 0.92;
        echoWet = 0.3;
        echoFb = 0.24;
        makeup = voiceClarityBoost ? 1.16 : 1.05;
        break;
    }

    this.noiseHighPass.frequency.setTargetAtTime(hpFreq, now, 0.02);
    this.lowFilter.frequency.setTargetAtTime(lowFreq, now, 0.02);
    this.lowFilter.gain.setTargetAtTime(lowGain, now, 0.02);
    this.midFilter.frequency.setTargetAtTime(midFreq, now, 0.02);
    this.midFilter.gain.setTargetAtTime(midGain, now, 0.02);
    this.presenceFilter.frequency.setTargetAtTime(presFreq, now, 0.02);
    this.presenceFilter.gain.setTargetAtTime(presGain, now, 0.02);
    this.highFilter.frequency.setTargetAtTime(highFreq, now, 0.02);
    this.highFilter.gain.setTargetAtTime(highGain, now, 0.02);

    this.compressor.threshold.setTargetAtTime(compThreshold, now, 0.02);
    this.compressor.knee.setTargetAtTime(compKnee, now, 0.02);
    this.compressor.ratio.setTargetAtTime(compRatio, now, 0.02);
    this.compressor.attack.setTargetAtTime(compAttack, now, 0.02);
    this.compressor.release.setTargetAtTime(compRelease, now, 0.02);

    this.dryGain.gain.setTargetAtTime(dry, now, 0.02);
    this.stageWetGain.gain.setTargetAtTime(stageWet, now, 0.02);
    this.echoWetGain.gain.setTargetAtTime(echoWet, now, 0.02);
    this.echoFeedback.gain.setTargetAtTime(echoFb, now, 0.02);
    this.masterGain.gain.setTargetAtTime(makeup, now, 0.02);
  }

  public async resume(): Promise<void> {
    if (this.context.state === 'suspended') {
      await this.context.resume();
    }
  }

  public dispose(): void {
    try {
      this.source.disconnect();
      this.masterGain.disconnect();
      this.monitorGain.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.context.close().catch(() => {});
  }
}

export function buildMicConstraints(config: {
  micDeviceId: string;
  noiseReduction: boolean;
  echoCancellation: boolean;
  voiceClarityBoost: boolean;
}): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {
    noiseSuppression: config.noiseReduction,
    echoCancellation: config.echoCancellation,
    autoGainControl: config.voiceClarityBoost,
  };
  if (config.micDeviceId && config.micDeviceId !== 'default') {
    constraints.deviceId = { ideal: config.micDeviceId };
  }
  return constraints;
}
