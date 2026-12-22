// Web Audio synths and a lookahead scheduler with a swing grid.

import { BarParts, Band, DrumVoice } from './band';
import { ImprovGenerator, Note } from './generator';
import { SLOTS_PER_BAR, Timeline } from './tunes';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export type Channel = 'lead' | 'piano' | 'bass' | 'drums';

const LEVEL: Record<Channel, number> = { lead: 1.1, piano: 0.9, bass: 0.3, drums: 0.65 };

export class Synth {
  readonly ctx: BaseAudioContext;
  readonly out: Record<Channel, GainNode>;
  private master: GainNode;
  private noise: AudioBuffer;
  private reverb: ConvolverNode;
  private reverbSend: GainNode;
  private pianoWave: PeriodicWave;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(1.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.22;
    this.reverbSend.connect(this.reverb).connect(this.master);

    const mk = (g: number, send: number) => {
      const n = ctx.createGain();
      n.gain.value = g;
      n.connect(this.master);
      if (send > 0) {
        const s = ctx.createGain();
        s.gain.value = send;
        n.connect(s).connect(this.reverbSend);
      }
      return n;
    };
    this.out = { lead: mk(LEVEL.lead, 1), piano: mk(LEVEL.piano, 0.8), bass: mk(LEVEL.bass, 0.2), drums: mk(LEVEL.drums, 0.5) };

    // A triangle with its octave and double octave brought up, as one wave per note.
    const harm = new Float32Array(32);
    for (let n = 1; n < 32; n += 2) harm[n] = (0.8 * 8 * (n % 4 === 1 ? 1 : -1)) / (Math.PI * n) ** 2;
    harm[2] = 0.32;
    harm[4] = 0.11;
    this.pianoWave = ctx.createPeriodicWave(new Float32Array(32), harm, { disableNormalization: true });

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  private impulse(seconds: number) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  /** A breathy, reedy horn: detuned saw + square through an enveloped low-pass, with a scoop and late vibrato. */
  horn(t: number, dur: number, midi: number, vel: number) {
    const ctx = this.ctx;
    const f = mtof(midi);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'square';
    o2.detune.value = 7;
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2.2;
    const bright = 900 + vel * 2600 + (midi - 60) * 25;
    lp.frequency.setValueAtTime(bright * 0.55, t);
    lp.frequency.linearRampToValueAtTime(bright, t + 0.025);
    lp.frequency.exponentialRampToValueAtTime(Math.max(500, bright * 0.5), t + Math.max(0.08, dur));
    const env = ctx.createGain();
    const peak = 0.11 + vel * 0.16;
    const end = t + dur;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.012);
    env.gain.linearRampToValueAtTime(peak * 0.78, t + 0.06);
    env.gain.setValueAtTime(peak * 0.78, Math.max(t + 0.06, end - 0.02));
    env.gain.exponentialRampToValueAtTime(0.0001, end + 0.07);

    for (const o of [o1, o2]) {
      o.frequency.setValueAtTime(f, t);
      // Scoop into accented notes.
      if (vel > 0.82) {
        o.detune.setValueAtTime(o === o2 ? -28 : -35, t);
        o.detune.linearRampToValueAtTime(o === o2 ? 7 : 0, t + 0.04);
      }
    }
    if (dur > 0.32) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.4;
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.006, t + dur * 0.8);
      lfo.connect(depth);
      depth.connect(o1.frequency);
      depth.connect(o2.frequency);
      lfo.start(t);
      lfo.stop(end + 0.1);
    }
    // Breath noise on the attack.
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const nb = ctx.createBiquadFilter();
    nb.type = 'bandpass';
    nb.frequency.value = f * 3;
    nb.Q.value = 1.5;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.05 * vel, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    n.connect(nb).connect(ng).connect(this.out.lead);
    n.start(t, Math.random() * 0.5);
    n.stop(t + 0.06);

    o1.connect(lp);
    o2.connect(g2).connect(lp);
    lp.connect(env).connect(this.out.lead);
    o1.start(t);
    o2.start(t);
    o1.stop(end + 0.1);
    o2.stop(end + 0.1);
  }

  bass(t: number, dur: number, midi: number, vel: number) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o.type = 'triangle';
    o2.type = 'sine';
    o.frequency.value = mtof(midi);
    o2.frequency.value = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(380, t + 0.15);
    const env = ctx.createGain();
    const peak = 0.5 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.006);
    env.gain.exponentialRampToValueAtTime(peak * 0.35, t + dur * 0.9);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(env).connect(this.out.bass);
    for (const x of [o, o2]) { x.start(t); x.stop(t + dur + 0.1); }
  }

  piano(t: number, dur: number, midis: number[], vel: number) {
    const ctx = this.ctx;
    const env = ctx.createGain();
    const peak = 0.16 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.004);
    env.gain.exponentialRampToValueAtTime(peak * 0.4, t + 0.25);
    env.gain.setValueAtTime(peak * 0.4, t + dur);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;
    // A little treble so the voicings speak over the bass and drums.
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 900;
    shelf.gain.value = 3;
    lp.connect(shelf).connect(env).connect(this.out.piano);
    midis.forEach((m, i) => {
      const spread = i * 0.006; // a hint of a roll
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.pianoWave);
      o.frequency.value = mtof(m);
      o.connect(lp);
      o.start(t + spread);
      o.stop(t + dur + 0.2);
    });
  }

  drum(t: number, voice: DrumVoice, vel: number) {
    const ctx = this.ctx;
    const out = this.out.drums;
    const noise = (hp: number, decay: number, gain: number, bp?: number) => {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = bp ? 'bandpass' : 'highpass';
      f.frequency.value = bp ?? hp;
      if (bp) f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain * vel, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      n.connect(f).connect(g).connect(out);
      n.start(t, Math.random() * 0.5);
      n.stop(t + decay + 0.02);
    };
    switch (voice) {
      case 'ride': {
        noise(7000, 0.55, 0.22);
        for (const fr of [2950, 4170, 5310]) {
          const o = ctx.createOscillator();
          o.type = 'square';
          o.frequency.value = fr;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 8000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.018 * vel, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
          o.connect(bp).connect(g).connect(out);
          o.start(t);
          o.stop(t + 0.4);
        }
        break;
      }
      case 'hat':
        noise(7500, 0.05, 0.35);
        break;
      case 'snare': {
        noise(0, 0.13, 0.4, 1900);
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(190, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.3 * vel, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.1);
        break;
      }
      case 'kick': {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(110, t);
        o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.9 * vel, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.3);
        break;
      }
    }
  }

  click(t: number, accent: boolean) {
    const o = this.ctx.createOscillator();
    o.frequency.value = accent ? 1760 : 1320;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(this.out.drums);
    o.start(t);
    o.stop(t + 0.06);
  }
}

/** A swung eighth grid: slot positions → beats. Triplets stay straight. */
export function swungBeats(slot: number, swing: number): number {
  const beat = Math.floor(slot / 2);
  const frac = slot - beat * 2; // 0..2 in eighths
  if (Math.abs(frac - 1) < 1e-6) return beat + swing;
  const thirds = frac * 3;
  if (Math.abs(thirds - Math.round(thirds)) < 1e-6 && Math.round(thirds) % 3 !== 0) return beat + frac / 2; // triplets
  return beat + (frac <= 1 ? frac * swing : swing + (frac - 1) * (1 - swing));
}

export interface Recorded {
  lead: Note[];
  bars: Map<number, BarParts>;
}

export const COUNT_IN = SLOTS_PER_BAR;

/**
 * How far ahead notes are queued, in seconds. A phone, busy drawing or feeding
 * wireless headphones, can stall for a good part of a second; a computer rarely
 * does. In the background, timers may only fire once a second.
 */
const AHEAD = { computer: 0.35, phone: 0.9, hidden: 2.5 };
/** The device's own buffer, in seconds. Nobody plays this live, so steady beats quick. */
const BUFFER = { computer: 0.05, phone: 0.2 };

interface Anchor {
  slot: number;
  time: number;
  bpm: number;
  swing: number;
}

export class Player {
  private device: 'phone' | 'computer' = matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer';
  private synth: Synth | null = null;
  private ctx: AudioContext | null = null;
  private timer = 0;
  private schedSlot = 0;
  /** Where the clock was last set, newest last. Notes already queued still follow the older ones. */
  private anchors: Anchor[] = [];
  private clock: { offset: number; lag: number; wall: number } | null = null;
  playing = false;
  bpm = 200;
  swing = 0.6;
  mute: Record<Channel, boolean> = { lead: false, piano: false, bass: false, drums: false };
  readonly recorded: Recorded = { lead: [], bars: new Map() };

  constructor(public timeline: Timeline, public gen: ImprovGenerator, public band: Band) {}

  private setAnchor(slot: number, time: number) {
    // Forget anchors that were never reached, and those no longer being heard.
    const heard = (this.ctx?.currentTime ?? 0) - 2;
    this.anchors = this.anchors.filter((a, i, all) => a.slot < slot && !(all[i + 1]?.time < heard));
    this.anchors.push({ slot, time, bpm: this.bpm, swing: this.swing });
  }

  private slotTime(slot: number) {
    const a = this.anchors[this.anchors.length - 1];
    return a.time + (swungBeats(slot, a.swing) - swungBeats(a.slot, a.swing)) * 60 / a.bpm;
  }

  /**
   * The audio time reaching the listener's ears. With a large buffer
   * `currentTime` moves in big steps, so the system clock carries it smoothly
   * from one step to the next. The lag of the output (a quarter of a second or
   * more on wireless headphones) is taken off, so the drawing matches the sound.
   */
  private heardTime(ctx: AudioContext): number {
    const wall = performance.now() / 1000;
    const offset = ctx.currentTime - wall;
    // The measured lag reads zero at first, so never go below the known buffer.
    const lag = Math.max(ctx.outputLatency || 0, ctx.baseLatency || 0);
    const c = this.clock;
    if (!c || c.offset - offset > 0.5) this.clock = { offset, lag, wall }; // starting, or back from a pause
    else {
      const dt = wall - c.wall;
      // Follow the top of each step; ease off slowly in case the clocks drift.
      c.offset = Math.max(offset, c.offset - dt * 0.002);
      c.lag += (lag - c.lag) * Math.min(1, dt * 2);
      c.wall = wall;
    }
    return wall + this.clock!.offset - this.clock!.lag;
  }

  /** The (fractional) slot sounding now, or null when stopped. */
  now(): number | null {
    if (!this.ctx || !this.playing) return null;
    const t = this.heardTime(this.ctx);
    const { slot, time, bpm, swing } = [...this.anchors].reverse().find((a) => a.time <= t) ?? this.anchors[0];
    const beats = (t - time) * bpm / 60 + swungBeats(slot, swing);
    const b = Math.floor(beats);
    const f = beats - b;
    return 2 * b + (f < swing ? f / swing : 1 + (f - swing) / (1 - swing));
  }

  setTempo(bpm: number) {
    this.bpm = bpm;
    if (this.playing) this.setAnchor(this.schedSlot, this.slotTime(this.schedSlot));
  }

  setSwing(sw: number) {
    this.swing = sw;
    if (this.playing) this.setAnchor(this.schedSlot, this.slotTime(this.schedSlot));
  }

  setMute(ch: Channel, muted: boolean) {
    this.mute[ch] = muted;
    if (this.synth) this.synth.out[ch].gain.value = muted ? 0 : LEVEL[ch];
  }

  async start() {
    this.stop();
    const ctx = new AudioContext({ latencyHint: BUFFER[this.device] });
    const synth = new Synth(ctx);
    this.ctx = ctx;
    this.synth = synth;
    for (const ch of Object.keys(this.mute) as Channel[]) this.setMute(ch, this.mute[ch]);
    await ctx.resume();
    if (this.ctx !== ctx) return; // stopped or restarted while the audio was waking up
    // A new take: the export must not mix it with the previous one.
    this.recorded.lead = [];
    this.recorded.bars.clear();
    this.schedSlot = -COUNT_IN;
    this.anchors = [];
    this.clock = null;
    this.setAnchor(-COUNT_IN, ctx.currentTime + 0.2);
    this.playing = true;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  /** Queue up extra at once, for when the page is about to go into the background. */
  topUp() {
    this.tick();
  }

  /** Wake the audio up again after a phone call or a spell in the background. */
  resume() {
    if (this.playing && this.ctx?.state !== 'running') void this.ctx?.resume().catch(() => {});
  }

  stop() {
    this.playing = false;
    window.clearInterval(this.timer);
    // Closing the context cuts anything already scheduled.
    void this.ctx?.close();
    this.ctx = null;
    this.synth = null;
  }

  private tick() {
    const synth = this.synth;
    if (!synth) return;
    // If the queue ran dry, carry on from here instead of rushing to catch up.
    const { currentTime } = synth.ctx;
    if (this.slotTime(this.schedSlot) < currentTime) this.setAnchor(this.schedSlot, currentTime + 0.1);
    const horizon = currentTime + (document.hidden ? AHEAD.hidden : AHEAD[this.device]);
    while (this.slotTime(this.schedSlot) < horizon) {
      this.scheduleSlot(synth, this.schedSlot);
      this.schedSlot++;
    }
  }

  private scheduleSlot(synth: Synth, slot: number) {
    if (slot < 0) {
      if (slot % 2 === 0) synth.click(this.slotTime(slot), slot === -COUNT_IN);
      return;
    }
    // Generate just ahead so the ternary mix takes effect within a beat or two.
    this.gen.generateUntil(slot + 6);
    const bar = Math.floor(slot / SLOTS_PER_BAR);
    const parts = [this.band.bar(bar), this.band.bar(bar + 1)];
    if (!this.recorded.bars.has(bar)) this.recorded.bars.set(bar, parts[0]);

    for (const n of this.gen.notes) {
      if (n.slot < slot || n.slot >= slot + 1) continue;
      const t = this.slotTime(n.slot);
      const dur = Math.max(0.05, (this.slotTime(n.slot + n.dur) - t) * 0.92);
      synth.horn(t, dur, n.midi, n.vel);
      this.recorded.lead.push(n);
    }
    for (const p of parts) {
      for (const b of p.bass) if (b.slot >= slot && b.slot < slot + 1) {
        const t = this.slotTime(b.slot);
        synth.bass(t, (this.slotTime(b.slot + b.dur) - t) * 0.9, b.midi, b.vel);
      }
      for (const c of p.comp) if (c.slot >= slot && c.slot < slot + 1) {
        const t = this.slotTime(c.slot);
        synth.piano(t, (this.slotTime(c.slot + c.dur) - t), c.midis, c.vel);
      }
      for (const d of p.drums) if (d.slot >= slot && d.slot < slot + 1) synth.drum(this.slotTime(d.slot), d.voice, d.vel);
    }
    // Housekeeping once per bar.
    if (slot % SLOTS_PER_BAR === 0) {
      this.gen.prune(slot - this.timeline.length * 2);
      this.band.prune(bar - this.timeline.bars * 2);
      const keepFrom = slot - this.timeline.length * 16;
      if (this.recorded.lead.length && this.recorded.lead[0].slot < keepFrom) this.recorded.lead = this.recorded.lead.filter((n) => n.slot >= keepFrom);
      for (const k of this.recorded.bars.keys()) if (k * SLOTS_PER_BAR < keepFrom) this.recorded.bars.delete(k);
    }
  }
}
