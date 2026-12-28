import { describe, expect, it } from "vitest";
import { createSoundPlayer } from "@/lib/sound-player";
import type { Sounds } from "@/lib/sounds";

type ParamCall = { kind: "set" | "lin" | "exp" | "target"; value: number; time: number };

class FakeAudioParam {
  value = 0;
  readonly calls: ParamCall[] = [];

  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ kind: "set", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ kind: "lin", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    if (value <= 0) throw new RangeError("exponentialRampToValueAtTime value must be positive");
    this.value = value;
    this.calls.push({ kind: "exp", value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ kind: "target", value, time });
    return this;
  }
}

class FakeNode {
  readonly connectedTo: FakeNode[] = [];
  disconnected = false;

  connect(target: FakeNode): FakeNode {
    this.connectedTo.push(target);
    return target;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeGainNode extends FakeNode {
  readonly gain = new FakeAudioParam();
}

class FakeBiquadFilterNode extends FakeNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new FakeAudioParam();
}

class FakeAudioBuffer {
  readonly channels: Float32Array[];

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class FakeSourceNode extends FakeNode {
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  stoppedNow = false;
  onended: (() => void) | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when?: number): void {
    if (when === undefined) this.stoppedNow = true;
    else this.stoppedAt = when;
  }

  finish(): void {
    this.onended?.();
  }
}

class FakeOscillatorNode extends FakeSourceNode {
  type: OscillatorType = "sine";
  readonly frequency = new FakeAudioParam();
}

class FakeBufferSourceNode extends FakeSourceNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
}

class FakeAudioContext {
  currentTime = 1;
  sampleRate = 44100;
  state: AudioContextState = "running";
  readonly destination = new FakeNode();
  readonly gains: FakeGainNode[] = [];
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly bufferSources: FakeBufferSourceNode[] = [];
  readonly filters: FakeBiquadFilterNode[] = [];
  readonly buffers: FakeAudioBuffer[] = [];
  resumeCalls = 0;
  closed = false;
  rejectResume = false;

  createGain(): FakeGainNode {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createOscillator(): FakeOscillatorNode {
    const node = new FakeOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource(): FakeBufferSourceNode {
    const node = new FakeBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  createBiquadFilter(): FakeBiquadFilterNode {
    const node = new FakeBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number): FakeAudioBuffer {
    const buffer = new FakeAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.rejectResume) return Promise.reject(new Error("blocked"));
    this.state = "running";
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = "suspended";
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }

  asAudioContext(): AudioContext {
    return this as unknown as AudioContext;
  }
}

const sampleSounds: Sounds = {
  coin: [
    { wave: "square", from: 660, ms: 60, gain: 0.2 },
    { wave: "square", from: 990, at: 50, ms: 120, gain: 0.25 },
  ],
  hurt: [{ wave: "square", from: 480, to: 160, ms: 160, gain: 0.2 }],
  wrong: [{ wave: "sawtooth", from: 150, to: 120, ms: 200, gain: 0.15, curve: "lin" }],
  shut: [
    { wave: "noise", from: 500, to: 120, ms: 180, gain: 0.25 },
    { wave: "triangle", from: 130, to: 50, ms: 200, gain: 0.3 },
  ],
  select: [{ wave: "triangle", from: 600, ms: 50, gain: 0.18 }],
  rain: [
    { wave: "noise", from: 700, to: 900, ms: 3000, gain: 0.1 },
    { wave: "sine", from: 200, ms: 1000, gain: 0.05 },
  ],
};

describe("createSoundPlayer", () => {
  it("creates the AudioContext lazily on the first play or resume", () => {
    const fake = new FakeAudioContext();
    let created = 0;
    const player = createSoundPlayer(sampleSounds, {
      context: () => {
        created += 1;
        return fake.asAudioContext();
      },
    });

    expect(created).toBe(0);
    player.play("select");
    expect(created).toBe(1);
    fake.currentTime += 0.1;
    player.play("select");
    expect(created).toBe(1);

    const fake2 = new FakeAudioContext();
    fake2.state = "suspended";
    let created2 = 0;
    const player2 = createSoundPlayer(sampleSounds, {
      context: () => {
        created2 += 1;
        return fake2.asAudioContext();
      },
    });
    expect(created2).toBe(0);
    player2.resume();
    expect(created2).toBe(1);
    expect(fake2.resumeCalls).toBe(1);
  });

  it("does nothing and never throws when AudioContext is unavailable", () => {
    const player = createSoundPlayer(sampleSounds, { context: () => null });
    expect(() => {
      player.resume();
      player.play("coin");
      player.setMuted(true);
      player.play("hurt");
      player.dispose();
    }).not.toThrow();

    const throwing = createSoundPlayer(sampleSounds, {
      context: () => {
        throw new Error("no audio");
      },
    });
    expect(() => {
      throwing.play("coin");
      throwing.resume();
      throwing.dispose();
    }).not.toThrow();
  });

  it("schedules oscillators with pitch ramps, gain envelopes and play options", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext(), volume: 0.5 });

    player.play("hurt", { pitch: 1.5, gain: 0.5 });

    // gains[0] is master gain, gains[1] is the voice gain.
    expect(fake.gains[0].gain.calls).toEqual([{ kind: "set", value: 0.5, time: 1 }]);
    expect(fake.oscillators).toHaveLength(1);
    const osc = fake.oscillators[0];
    expect(osc.type).toBe("square");
    expect(osc.startedAt).toBeCloseTo(1);
    expect(osc.stoppedAt).toBeCloseTo(1.16);
    expect(osc.frequency.calls).toEqual([
      { kind: "set", value: 720, time: 1 },
      { kind: "exp", value: 240, time: expect.closeTo(1.16, 6) },
    ]);

    const env = fake.gains[1].gain.calls;
    expect(env[0]).toEqual({ kind: "set", value: 0.0001, time: 1 });
    expect(env[1]).toEqual({ kind: "lin", value: expect.closeTo(0.1, 6), time: expect.closeTo(1.004, 6) });
    expect(env[2]).toEqual({ kind: "exp", value: 0.0001, time: expect.closeTo(1.16, 6) });

    // Linear curve uses linear ramps for both frequency and gain decay.
    player.play("wrong");
    const linOsc = fake.oscillators[1];
    expect(linOsc.frequency.calls[1].kind).toBe("lin");
    expect(fake.gains[2].gain.calls[2]).toEqual({ kind: "lin", value: 0.0001, time: expect.closeTo(1.2, 6) });
  });

  it("reuses one shared 1-second noise buffer routed through a low-pass filter", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });

    player.play("shut");
    fake.currentTime += 0.5;
    player.play("shut");

    expect(fake.buffers).toHaveLength(1);
    expect(fake.buffers[0].length).toBe(44100);
    expect(fake.buffers[0].sampleRate).toBe(44100);
    const samples = fake.buffers[0].getChannelData(0);
    expect(samples.some((sample) => sample !== 0)).toBe(true);
    expect(samples.every((sample) => sample >= -1 && sample <= 1)).toBe(true);

    expect(fake.bufferSources).toHaveLength(2);
    expect(fake.bufferSources[0].buffer).toBe(fake.buffers[0]);
    expect(fake.bufferSources[1].buffer).toBe(fake.buffers[0]);
    expect(fake.bufferSources[0].loop).toBe(true);

    expect(fake.filters).toHaveLength(2);
    expect(fake.filters[0].type).toBe("lowpass");
    expect(fake.filters[0].frequency.calls).toEqual([
      { kind: "set", value: 500, time: 1 },
      { kind: "exp", value: 120, time: expect.closeTo(1.18, 6) },
    ]);
    expect(fake.bufferSources[0].connectedTo).toEqual([fake.filters[0]]);
  });

  it("does not start the same sound twice within 40 ms, but allows different sounds", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });

    player.play("select");
    fake.currentTime += 0.02;
    player.play("select");
    expect(fake.oscillators).toHaveLength(1);

    // Another sound is unaffected by select's cooldown.
    player.play("hurt");
    expect(fake.oscillators).toHaveLength(2);

    // At 40 ms since the first select, it plays again.
    fake.currentTime += 0.02;
    player.play("select");
    expect(fake.oscillators).toHaveLength(3);
  });

  it("caps active voices at 12 and disconnects nodes when they end", () => {
    const fake = new FakeAudioContext();
    const many: Sounds = {
      boss: Array.from({ length: 8 }, (_, index) => ({ wave: "triangle" as const, from: 200 + index * 20, ms: 100 })),
      shut: [{ wave: "noise", from: 800, ms: 100 }],
    };
    const player = createSoundPlayer(many, { context: () => fake.asAudioContext() });

    player.play("boss"); // 8 voices active
    fake.currentTime += 0.05;
    player.play("boss"); // only 4 more fit -> 12 active total, 4 dropped

    expect(fake.oscillators).toHaveLength(12);
    player.play("shut"); // 0 fit -> dropped
    expect(fake.bufferSources).toHaveLength(0);

    // Finishing one voice disconnects its oscillator and gain node and frees a slot.
    fake.oscillators[0].finish();
    expect(fake.oscillators[0].disconnected).toBe(true);
    expect(fake.gains[1].disconnected).toBe(true);

    fake.currentTime += 0.05;
    player.play("shut");
    expect(fake.bufferSources).toHaveLength(1);

    // Finishing a noise voice disconnects source, filter and gain node.
    fake.bufferSources[0].finish();
    expect(fake.bufferSources[0].disconnected).toBe(true);
    expect(fake.filters[0].disconnected).toBe(true);
    expect(fake.gains[fake.gains.length - 1].disconnected).toBe(true);
  });

  it("mutes and unmutes cleanly", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext(), volume: 0.8 });

    expect(player.muted()).toBe(false);
    player.play("select");
    expect(fake.oscillators).toHaveLength(1);

    player.setMuted(true);
    expect(player.muted()).toBe(true);
    expect(fake.gains[0].gain.value).toBe(0);

    fake.currentTime += 0.1;
    player.play("select");
    expect(fake.oscillators).toHaveLength(1);

    player.setMuted(false);
    expect(player.muted()).toBe(false);
    expect(fake.gains[0].gain.value).toBe(0.8);

    player.play("select");
    expect(fake.oscillators).toHaveLength(2);
  });

  it("stops active voices, disconnects master gain and closes the context on dispose", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });

    player.play("coin");
    expect(fake.oscillators).toHaveLength(2);

    player.dispose();
    expect(fake.closed).toBe(true);
    expect(fake.gains[0].disconnected).toBe(true);
    expect(fake.oscillators.every((osc) => osc.stoppedNow && osc.disconnected)).toBe(true);

    // Subsequent calls do nothing.
    fake.currentTime += 0.1;
    player.play("select");
    player.resume();
    expect(fake.oscillators).toHaveLength(2);
  });

  it("keeps a loop going without an end, and only changes how loud it is", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });

    // Silence needs no audio at all.
    player.loop("rain", 0);
    expect(fake.gains).toHaveLength(0);

    player.loop("rain", 0.5);
    expect(fake.bufferSources).toHaveLength(1);
    expect(fake.bufferSources[0]).toMatchObject({ loop: true, stoppedAt: null, stoppedNow: false });
    expect(fake.bufferSources[0].startedAt).not.toBeNull();
    // The noise is long enough that nobody hears it come round.
    expect(fake.bufferSources[0].buffer!.length / 44100).toBeGreaterThanOrEqual(4);
    // The tone, and what makes the noise swell up and down once every `ms` there and back.
    expect(fake.oscillators.map((node) => node.frequency.value).sort()).toEqual([1000 / 6000, 200]);
    const level = fake.gains[1].gain;
    expect(level.calls.at(-1)).toMatchObject({ kind: "target", value: 0.5 });

    player.loop("rain", 1);
    player.loop("rain", 0);
    expect(fake.bufferSources).toHaveLength(1);
    expect(level.calls.slice(-2).map((call) => call.value)).toEqual([1, 0]);
    // The other sounds go on as always.
    player.play("select");
    expect(fake.oscillators).toHaveLength(3);
  });

  it("loops only what is made for it, and survives a browser with no audio", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });
    player.loop("coin", 1);
    expect(fake.gains).toHaveLength(0);
    player.loop("rain", Number.NaN);
    expect(fake.gains).toHaveLength(0);
    const silent = createSoundPlayer({ coin: sampleSounds.coin }, { context: () => fake.asAudioContext() });
    silent.loop("rain", 1);
    expect(fake.bufferSources).toHaveLength(0);
    expect(() => createSoundPlayer(sampleSounds, { context: () => null }).loop("rain", 1)).not.toThrow();
  });

  it("holds everything while nobody is there, and a sound does not wake it up", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });
    player.hold(true);
    player.hold(false);
    player.loop("rain", 1);
    player.hold(true);
    expect(fake.state).toBe("suspended");
    player.play("select");
    expect(fake.state).toBe("suspended");
    player.hold(false);
    expect(fake.state).toBe("running");
  });

  it("ends the loops on dispose", () => {
    const fake = new FakeAudioContext();
    const player = createSoundPlayer(sampleSounds, { context: () => fake.asAudioContext() });
    player.loop("rain", 1);
    player.dispose();
    expect([...fake.bufferSources, ...fake.oscillators].every((node) => node.stoppedNow && node.disconnected)).toBe(true);
    player.loop("rain", 1);
    player.hold(true);
    expect(fake.bufferSources).toHaveLength(1);
  });
});
