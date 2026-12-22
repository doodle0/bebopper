// The rhythm section: walking bass, rootless-voicing comping and swing drums,
// generated one bar at a time so it follows the chart forever.

import { Rng } from './generator';
import type { Harmony } from './harmony';
import { Chord, Quality, def, mod12 } from './theory';
import { SLOTS_PER_BAR, Timeline, sameChord } from './tunes';

export interface BassNote { slot: number; dur: number; midi: number; vel: number }
export interface CompHit { slot: number; dur: number; midis: number[]; vel: number }
export type DrumVoice = 'ride' | 'hat' | 'snare' | 'kick';
export interface DrumHit { slot: number; voice: DrumVoice; vel: number }

export interface BarParts {
  bass: BassNote[];
  comp: CompHit[];
  drums: DrumHit[];
}

// Rootless voicings (A form: 3-5/13-7-9, B form: 7-9-3-5/13).
const VOICINGS: Record<Quality, [number[], number[]]> = {
  maj: [[4, 7, 11, 14], [11, 14, 16, 19]],
  dom: [[4, 9, 10, 14], [10, 14, 16, 21]],
  domb9: [[4, 8, 10, 13], [10, 13, 16, 20]],
  min7: [[3, 7, 10, 14], [10, 14, 15, 19]],
  min6: [[3, 7, 9, 14], [9, 14, 15, 19]],
  halfdim: [[3, 6, 10, 12], [10, 12, 15, 18]],
  dim: [[3, 6, 9, 12], [9, 12, 15, 18]],
};

export class Band {
  private cache = new Map<number, BarParts>();
  private bassPrev = 41;
  private compCenter = 62;
  private lastBar = -1;

  constructor(private timeline: Timeline, private harmony: Harmony, private rng: Rng = Math.random) {}

  bar(bar: number): BarParts {
    let parts = this.cache.get(bar);
    if (!parts) {
      // Bars are generated in order so the bass and voicings can voice-lead.
      for (let b = Math.max(this.lastBar + 1, bar - 4); b <= bar; b++) {
        if (!this.cache.has(b)) this.cache.set(b, this.make(b));
      }
      this.lastBar = Math.max(this.lastBar, bar);
      parts = this.cache.get(bar)!;
    }
    return parts;
  }

  prune(beforeBar: number) {
    for (const k of this.cache.keys()) if (k < beforeBar) this.cache.delete(k);
  }

  private make(bar: number): BarParts {
    const s0 = bar * SLOTS_PER_BAR;
    return { bass: this.walk(s0), comp: this.compBar(s0), drums: this.drumBar(s0) };
  }

  // ------------------------------------------------------------------ bass

  private walk(s0: number): BassNote[] {
    const out: BassNote[] = [];
    for (let beat = 0; beat < 4; beat++) {
      const slot = s0 + beat * 2;
      const chord = this.timeline.chordAt(slot);
      const next = this.timeline.chordAt(slot + 2);
      const isStart = this.timeline.changeBefore(slot) === slot;
      const changeNext = !sameChord(next, chord);
      const barOne = beat === 0; // restate the harmony when a chord lasts several bars
      let midi: number;
      if (isStart) {
        midi = this.place(chord.root, this.bassPrev, 0);
      } else if (barOne) {
        midi = this.place(mod12(chord.root + (this.rng() < 0.7 ? 0 : def(chord).stack[2])), this.bassPrev, 1);
      } else if (changeNext) {
        // Chromatic approach (or fifth above) into the next root.
        const target = this.place(next.root, this.bassPrev, 0);
        const r = this.rng();
        midi = r < 0.6 ? target + (this.bassPrev > target ? 1 : -1) : r < 0.8 ? target + 7 - 12 * +(target + 7 > 52) : target - 1;
        if (midi === this.bassPrev) midi = target + (midi > target ? -1 : 1);
      } else {
        const tones = def(chord).stack.slice(1, 4).concat(def(chord).bebop.slice(1, 2)).map((o) => mod12(chord.root + o));
        midi = this.place(tones[Math.floor(this.rng() * tones.length)], this.bassPrev, 1);
      }
      if (midi < 28) midi += 12; // below the low E string
      const vel = beat % 2 === 0 ? 0.85 : 0.78;
      out.push({ slot, dur: 2, midi, vel });
      // Skip-beat ghost note now and then.
      if (!isStart && this.rng() < 0.06) out.push({ slot: slot + 1, dur: 1, midi: midi, vel: 0.4 });
      this.bassPrev = midi;
    }
    return out;
  }

  /** Place a pitch class near `prev` inside the bass range (E1–C3). */
  private place(pc: number, prev: number, minStep: number): number {
    let best = 40;
    let bestD = Infinity;
    for (let m = 28; m <= 50; m++) {
      if (mod12(m) !== pc) continue;
      let d = Math.abs(m - prev);
      if (d < minStep) d += 12;
      d += Math.max(0, Math.abs(m - 40) - 8) * 0.5; // stay near the middle
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  // ------------------------------------------------------------------ comp

  private voicing(written: Chord, slot: number): number[] {
    let c = written;
    let [a, b] = VOICINGS[c.quality];
    if (c.quality === 'dom' || c.quality === 'domb9') {
      // Colour dominants the way the soloist hears them: same 9th, same 13th, same substitution.
      const heard = this.harmony.at(slot);
      const { stack } = heard.mode;
      c = heard;
      a = [4, stack[6] - 12, 10, stack[4]];
      b = [10, stack[4], 16, stack[6]];
    }
    let best: number[] = [];
    let bestD = Infinity;
    for (const form of [a, b]) {
      for (let oct = 3; oct <= 5; oct++) {
        const v = form.map((i) => 12 * oct + c.root + i);
        const center = v.reduce((x, y) => x + y, 0) / v.length;
        const d = Math.abs(center - this.compCenter) + Math.abs(center - 62) * 0.5;
        if (v[0] >= 48 && v[v.length - 1] <= 76 && d < bestD) { bestD = d; best = v; }
      }
    }
    this.compCenter = best.reduce((x, y) => x + y, 0) / best.length;
    return best;
  }

  private compBar(s0: number): CompHit[] {
    const out: CompHit[] = [];
    const segs: { start: number; end: number; chord: Chord }[] = [];
    for (let s = s0; s < s0 + SLOTS_PER_BAR; ) {
      const c = this.timeline.chordAt(s);
      const end = Math.min(s0 + SLOTS_PER_BAR, s - this.timeline.local(s) + this.timeline.chordAt(s).end);
      segs.push({ start: s, end, chord: c });
      s = end;
    }
    for (const seg of segs) {
      const len = seg.end - seg.start;
      const v = this.voicing(seg.chord, seg.start);
      // Comping rhythms relative to the chord's first slot (eighths).
      const patterns: number[][] = len >= 8
        ? [[0, 3], [3], [-1, 3], [1, 5], [3, 6], [0], [-1], [2, 5]]
        : [[0], [-1], [1], [], [0, 3]];
      let hits = patterns[Math.floor(this.rng() * patterns.length)];
      hits = hits.filter((h) => h < len);
      for (const h of hits) {
        const slot = seg.start + h;
        const short = h % 2 !== 0 || this.rng() < 0.5;
        out.push({ slot, dur: short ? 0.8 : 1.6, midis: v, vel: h % 2 ? 0.62 : 0.52 });
      }
    }
    return out;
  }

  // ----------------------------------------------------------------- drums

  private drumBar(s0: number): DrumHit[] {
    const out: DrumHit[] = [];
    // Ride: ding, ding-da, ding, ding-da.
    for (const [o, v] of [[0, 0.62], [2, 0.75], [3, 0.5], [4, 0.62], [6, 0.75], [7, 0.5]] as const) {
      out.push({ slot: s0 + o, voice: 'ride', vel: v + (this.rng() - 0.5) * 0.08 });
    }
    out.push({ slot: s0 + 2, voice: 'hat', vel: 0.7 }, { slot: s0 + 6, voice: 'hat', vel: 0.7 });
    for (let b = 0; b < 4; b++) out.push({ slot: s0 + b * 2, voice: 'kick', vel: 0.18 }); // feathered
    // Snare chatter on off-beats; a kick "bomb" once in a while.
    for (let o = 1; o < 8; o += 2) if (this.rng() < 0.16) out.push({ slot: s0 + o, voice: 'snare', vel: 0.25 + this.rng() * 0.35 });
    if (this.rng() < 0.08) out.push({ slot: s0 + 7, voice: 'kick', vel: 0.6 });
    if (this.timeline.local(s0) === this.timeline.length - SLOTS_PER_BAR) {
      out.push({ slot: s0 + 5, voice: 'snare', vel: 0.6 }, { slot: s0 + 7, voice: 'snare', vel: 0.75 }); // end-of-chorus fill
    }
    return out;
  }
}
