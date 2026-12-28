import { DEFAULT_GAIN, LOOPING_SOUNDS, type SoundName, type Sounds, type Voice } from "./sounds";

// Browser Web Audio player for synthesised sounds (content/sounds.json).
// Creates the AudioContext lazily on the first play or resume, caps concurrent voices,
// debounces rapid repeats of the same sound, and disconnects finished nodes.

export type SoundPlayerOptions = {
  /** Custom AudioContext factory (defaults to window.AudioContext / webkitAudioContext). */
  context?: () => AudioContext | null;
  /** Master volume, 0 to 1 (default 1). */
  volume?: number;
};

export type PlayOptions = {
  /** Pitch multiplier applied to every voice frequency (default 1). */
  pitch?: number;
  /** Gain multiplier applied to every voice (default 1). */
  gain?: number;
};

export type SoundPlayer = {
  play(name: SoundName, options?: PlayOptions): void;
  /** Keeps a sound of LOOPING_SOUNDS going at this loudness (0 to 1), getting there little by little. 0 is silence. */
  loop(name: SoundName, level: number): void;
  /** Holds everything still while nobody is there to hear it (another tab), and goes on. */
  hold(on: boolean): void;
  setMuted(muted: boolean): void;
  muted(): boolean;
  resume(): void;
  dispose(): void;
};

const MIN_GAIN = 0.0001;
const MAX_ACTIVE_VOICES = 12;
const COOLDOWN_SEC = 0.04;
const MAX_ATTACK_SEC = 0.004;
/** How fast a loop gets to a new loudness: most of the way in this long. */
const SWELL_SEC = 0.6;
/** The noise of a loop is this long, so nobody hears it come round. */
const LOOP_NOISE_SEC = 5;

type AudioWindow = typeof globalThis & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

function defaultContext(): AudioContext | null {
  const host = globalThis as AudioWindow;
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore nodes that are already disconnected.
  }
}

export function createSoundPlayer(sounds: Sounds, options: SoundPlayerOptions = {}): SoundPlayer {
  const makeContext = options.context ?? defaultContext;
  const masterVolume = Number.isFinite(options.volume) ? clamp(options.volume as number, 0, 1) : 1;

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let loopNoise: AudioBuffer | null = null;
  let isMuted = false;
  let disposed = false;
  let held = false;

  const lastPlayed = new Map<SoundName, number>();
  const activeVoices = new Set<() => void>();
  const loops = new Map<SoundName, { gain: GainNode; stop: () => void }>();

  function ensureContext(): AudioContext | null {
    if (disposed) return null;
    if (ctx) return ctx;
    let created: AudioContext | null = null;
    try {
      created = makeContext();
    } catch {
      return null;
    }
    if (!created) return null;
    ctx = created;
    try {
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(isMuted ? 0 : masterVolume, ctx.currentTime);
      masterGain.connect(ctx.destination);
    } catch {
      safeDisconnect(masterGain);
      masterGain = null;
      ctx = null;
      return null;
    }
    return ctx;
  }

  function resumeIfSuspended(audio: AudioContext): void {
    if (held || audio.state !== "suspended") return;
    try {
      void Promise.resolve(audio.resume()).catch(() => undefined);
    } catch {
      // Ignore browsers that refuse resume outside a gesture.
    }
  }

  function makeNoise(audio: AudioContext, seconds: number): AudioBuffer {
    const sampleRate = audio.sampleRate > 0 ? audio.sampleRate : 44100;
    const length = Math.max(1, Math.round(sampleRate * seconds));
    const buffer = audio.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) channel[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function getNoiseBuffer(audio: AudioContext): AudioBuffer {
    noiseBuffer ??= makeNoise(audio, 1);
    return noiseBuffer;
  }

  /** Starts every voice of a loop, silent, into a gain of its own. */
  function startLoop(audio: AudioContext, destination: AudioNode, voices: readonly Voice[]): { gain: GainNode; stop: () => void } | null {
    const nodes: AudioNode[] = [];
    const sources: (OscillatorNode | AudioBufferSourceNode)[] = [];
    const keep = <T extends AudioNode>(node: T): T => {
      nodes.push(node);
      return node;
    };
    const stop = () => {
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // Ignore sources that never started.
        }
      }
      for (const node of nodes) safeDisconnect(node);
    };
    try {
      const gain = keep(audio.createGain());
      gain.gain.setValueAtTime(0, audio.currentTime);
      gain.connect(destination);
      for (const voice of voices) {
        const level = keep(audio.createGain());
        level.gain.setValueAtTime(clamp(voice.gain ?? DEFAULT_GAIN, 0, 1), audio.currentTime);
        level.connect(gain);
        const to = voice.to ?? voice.from;
        let pitch: AudioParam;
        if (voice.wave === "noise") {
          loopNoise ??= makeNoise(audio, LOOP_NOISE_SEC);
          const source = keep(audio.createBufferSource());
          source.buffer = loopNoise;
          source.loop = true;
          const filter = keep(audio.createBiquadFilter());
          filter.type = "lowpass";
          pitch = filter.frequency;
          source.connect(filter);
          filter.connect(level);
          sources.push(source);
        } else {
          const source = keep(audio.createOscillator());
          source.type = voice.wave;
          pitch = source.frequency;
          source.connect(level);
          sources.push(source);
        }
        pitch.setValueAtTime((voice.from + to) / 2, audio.currentTime);
        if (to !== voice.from) {
          const swell = keep(audio.createOscillator());
          swell.type = "sine";
          swell.frequency.setValueAtTime(1000 / (voice.ms * 2), audio.currentTime);
          const depth = keep(audio.createGain());
          depth.gain.setValueAtTime(Math.abs(to - voice.from) / 2, audio.currentTime);
          swell.connect(depth);
          depth.connect(pitch);
          sources.push(swell);
        }
      }
      for (const source of sources) source.start();
      return { gain, stop };
    } catch {
      stop();
      return null;
    }
  }

  function scheduleVoice(audio: AudioContext, destination: AudioNode, voice: Voice, now: number, pitch: number, gainScale: number): boolean {
    if (activeVoices.size >= MAX_ACTIVE_VOICES) return false;

    const peak = clamp((voice.gain ?? DEFAULT_GAIN) * gainScale, 0, 1);
    if (peak <= MIN_GAIN) return false;

    const startTime = now + (voice.at ?? 0) / 1000;
    const duration = voice.ms / 1000;
    const endTime = startTime + duration;
    const attack = Math.min(MAX_ATTACK_SEC, duration * 0.25);
    const curve = voice.curve ?? "exp";
    const maxHz = audio.sampleRate > 0 ? Math.min(20000, audio.sampleRate * 0.49) : 20000;
    const fromHz = clamp(voice.from * pitch, 20, maxHz);
    const toHz = voice.to !== undefined ? clamp(voice.to * pitch, 20, maxHz) : undefined;

    let source: OscillatorNode | AudioBufferSourceNode | null = null;
    let filter: BiquadFilterNode | null = null;
    let voiceGain: GainNode | null = null;
    let cleaned = false;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activeVoices.delete(stopAndClean);
      safeDisconnect(source);
      safeDisconnect(filter);
      safeDisconnect(voiceGain);
    };

    const stopAndClean = () => {
      try {
        source?.stop();
      } catch {
        // Ignore sources that already stopped.
      }
      cleanup();
    };

    try {
      voiceGain = audio.createGain();
      voiceGain.gain.setValueAtTime(MIN_GAIN, startTime);
      voiceGain.gain.linearRampToValueAtTime(peak, startTime + attack);
      if (curve === "lin") {
        voiceGain.gain.linearRampToValueAtTime(MIN_GAIN, endTime);
      } else {
        voiceGain.gain.exponentialRampToValueAtTime(MIN_GAIN, endTime);
      }
      voiceGain.connect(destination);

      if (voice.wave === "noise") {
        const bufferSource = audio.createBufferSource();
        bufferSource.buffer = getNoiseBuffer(audio);
        bufferSource.loop = true;

        filter = audio.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(fromHz, startTime);
        if (toHz !== undefined && toHz !== fromHz) {
          if (curve === "lin") filter.frequency.linearRampToValueAtTime(toHz, endTime);
          else filter.frequency.exponentialRampToValueAtTime(toHz, endTime);
        }

        bufferSource.connect(filter);
        filter.connect(voiceGain);
        source = bufferSource;
      } else {
        const osc = audio.createOscillator();
        osc.type = voice.wave;
        osc.frequency.setValueAtTime(fromHz, startTime);
        if (toHz !== undefined && toHz !== fromHz) {
          if (curve === "lin") osc.frequency.linearRampToValueAtTime(toHz, endTime);
          else osc.frequency.exponentialRampToValueAtTime(toHz, endTime);
        }
        osc.connect(voiceGain);
        source = osc;
      }

      activeVoices.add(stopAndClean);
      source.onended = cleanup;
      source.start(startTime);
      source.stop(endTime);
      return true;
    } catch {
      cleanup();
      return false;
    }
  }

  return {
    play(name: SoundName, playOptions?: PlayOptions): void {
      if (disposed || isMuted) return;
      const voices = sounds[name];
      if (!voices || voices.length === 0) return;

      const audio = ensureContext();
      if (!audio || !masterGain) return;
      resumeIfSuspended(audio);

      const now = audio.currentTime;
      const previous = lastPlayed.get(name);
      if (previous !== undefined && now - previous < COOLDOWN_SEC - 1e-9) return;

      const rawPitch = playOptions?.pitch ?? 1;
      const pitch = Number.isFinite(rawPitch) && rawPitch > 0 ? rawPitch : 1;
      const rawGain = playOptions?.gain ?? 1;
      const gainScale = Number.isFinite(rawGain) ? clamp(rawGain, 0, 4) : 1;
      if (gainScale <= 0) return;

      let started = false;
      for (const voice of voices) {
        if (scheduleVoice(audio, masterGain, voice, now, pitch, gainScale)) started = true;
      }
      if (started) lastPlayed.set(name, now);
    },

    loop(name: SoundName, wanted: number): void {
      if (disposed || !LOOPING_SOUNDS.includes(name)) return;
      const level = Number.isFinite(wanted) ? clamp(wanted, 0, 1) : 0;
      let loop = loops.get(name);
      if (!loop && level > 0) {
        const voices = sounds[name];
        const audio = voices && voices.length > 0 ? ensureContext() : null;
        if (!voices || !audio || !masterGain) return;
        resumeIfSuspended(audio);
        const started = startLoop(audio, masterGain, voices);
        if (!started) return;
        loops.set(name, started);
        loop = started;
      }
      if (!loop || !ctx) return;
      try {
        loop.gain.gain.setTargetAtTime(level, ctx.currentTime, SWELL_SEC / 3);
      } catch {
        // Ignore errors from a closed context.
      }
    },

    hold(on: boolean): void {
      if (disposed || held === on) return;
      held = on;
      if (!ctx) return;
      if (!on) return resumeIfSuspended(ctx);
      try {
        void Promise.resolve(ctx.suspend()).catch(() => undefined);
      } catch {
        // Ignore a context that cannot be held.
      }
    },

    setMuted(muted: boolean): void {
      isMuted = muted;
      if (ctx && masterGain) {
        try {
          masterGain.gain.setValueAtTime(isMuted ? 0 : masterVolume, ctx.currentTime);
        } catch {
          // Ignore errors from a closed context.
        }
      }
    },

    muted(): boolean {
      return isMuted;
    },

    resume(): void {
      if (disposed) return;
      const audio = ensureContext();
      if (!audio) return;
      resumeIfSuspended(audio);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const stop of [...activeVoices]) stop();
      activeVoices.clear();
      for (const { stop } of loops.values()) stop();
      loops.clear();
      safeDisconnect(masterGain);
      masterGain = null;
      noiseBuffer = null;
      loopNoise = null;
      lastPlayed.clear();
      const audio = ctx;
      ctx = null;
      if (audio) {
        try {
          void Promise.resolve(audio.close()).catch(() => undefined);
        } catch {
          // Ignore errors when closing an unavailable context.
        }
      }
    },
  };
}
