// The improviser: a continuous eighth-note line built cell by cell.
//
// Each cell is one element (arpeggio, enclosure or scale figure) drawn from
// the pattern library. Cells start on a beat; the generator keeps chord tones
// on beats, voice-leads each cell from the last pitch, steers the register,
// and chooses elements so the *realised* share of notes tracks the target
// mix from the ternary plot.

import {
  ARPEGGIOS, ArpPattern, ELEMENTS, ENCLOSURES, Element, EncMove,
  PatternBase, SCALES, ScalePattern, TARGET_WEIGHTS, degreeSemitones,
} from './patterns';
import { Chord, beatPcs, chordPcs, def, mod12, parentPcs, pitchName, stepInSet } from './theory';
import { Timeline } from './tunes';

export interface Note {
  slot: number; // eighth-note position (fractional for triplets), absolute
  dur: number; // in slots
  midi: number;
  vel: number; // 0..1
  el: Element;
  cell: number;
}

export interface Cell {
  id: number;
  el: Element;
  pattern: string; // pattern id
  label: string;
  slot: number;
  end: number;
}

export type Weights = Record<Element, number>;

export interface GenOptions {
  low: number;
  high: number;
  /** 0 = long unbroken lines, 1 = short phrases with lots of air. */
  space: number;
}

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: Rng, items: T[], weight: (t: T) => number): T | undefined {
  const ws = items.map(weight);
  const total = ws.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return undefined;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

const allows = (p: PatternBase, c: Chord) => !p.only || p.only.includes(c.quality);

const HISTORY = 64;

export class ImprovGenerator {
  notes: Note[] = [];
  cells: Cell[] = [];
  /** Uses per pattern id, for the pattern-library display. */
  usage: Record<string, number> = {};
  weights: Weights = { arp: 1 / 3, enc: 1 / 3, scale: 1 / 3 };
  opts: GenOptions = { low: 55, high: 82, space: 0.35 };

  private cursor: number;
  private p = 67;
  private dir: 1 | -1 = -1;
  private phraseEnd = -1;
  private nextId = 1;
  private recent: Element[] = [];

  constructor(public timeline: Timeline, private rng: Rng = Math.random, startSlot = 0) {
    this.cursor = startSlot;
  }

  get position() {
    return this.cursor;
  }

  /** Realised share of each element over the recent notes. */
  realised(): Weights {
    const out: Weights = { arp: 0, enc: 0, scale: 0 };
    for (const e of this.recent) out[e]++;
    const n = this.recent.length || 1;
    for (const e of ELEMENTS) out[e] /= n;
    return out;
  }

  /** Drop notes and cells that ended before `slot`. */
  prune(slot: number) {
    this.notes = this.notes.filter((n) => n.slot + n.dur >= slot);
    this.cells = this.cells.filter((c) => c.end >= slot);
  }

  generateUntil(slot: number) {
    let guard = 0;
    while (this.cursor < slot && guard++ < 1000) this.step();
  }

  // ------------------------------------------------------------------ phrasing

  private step() {
    if (this.cursor >= this.phraseEnd) {
      this.startPhrase();
      return;
    }
    const room = this.phraseEnd - this.cursor;
    if (room < 2) {
      this.endPhrase();
      return;
    }
    if (room >= 6 && this.rng() < 0.4) this.breathe();
    // Now and then leap against the line's direction, then fill the gap.
    if (this.rng() < 0.45) {
      const leap = -this.dir * (6 + Math.floor(this.rng() * 5));
      if (this.p + leap > this.opts.low + 3 && this.p + leap < this.opts.high - 3) this.p += leap;
    }
    this.emitCell(this.chooseElement(), this.phraseEnd - this.cursor);
    if (this.phraseEnd - this.cursor < 2) this.endPhrase();
  }

  /** Break up the eighths: hold the last off-beat note across the next beat. */
  private breathe() {
    const last = this.notes[this.notes.length - 1];
    if (last.slot % 2 !== 1 || last.slot + last.dur !== this.cursor) return;
    last.dur += 2;
    this.cursor += 2;
    const cell = this.cells.find((c) => c.id === last.cell);
    if (cell) cell.end = this.cursor;
  }

  private startPhrase() {
    const sp = this.opts.space;
    const first = this.notes.length === 0;
    // Rest before the phrase (in eighths); odd values give off-beat pickups.
    const rests = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 16];
    const rest = first ? Math.floor(this.rng() * 4) : pick(this.rng, rests, (r) => Math.exp(-Math.abs(r - (1 + sp * 11)) / 3.5))!;
    this.cursor += rest;
    // About seven phrases in ten start off the beat.
    if ((this.cursor % 2 === 1) !== this.rng() < 0.7) this.cursor++;
    const lens = [4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40];
    const target = 28 * Math.exp(-1.7 * sp);
    const len = pick(this.rng, lens, (l) => Math.exp(-Math.abs(Math.log(l / target)) / 0.5))!;

    let pickupSlot = -1;
    if (this.cursor % 2 === 1) {
      pickupSlot = this.cursor;
      this.cursor += 1;
    }
    this.phraseEnd = this.cursor + len;
    // Re-enter the line from a fresh register now and then.
    if (rest >= 3 && this.rng() < 0.4) this.p = this.opts.low + 8 + Math.floor(this.rng() * (this.opts.high - this.opts.low - 14));
    const firstNote = this.notes.length;
    this.emitCell(this.chooseElement(), this.phraseEnd - this.cursor);
    if (pickupSlot >= 0 && this.notes.length > firstNote) {
      const head = this.notes[firstNote];
      const chord = this.timeline.chordAt(head.slot);
      const below = head.midi - 1 >= this.opts.low && (head.midi + 3 > this.opts.high || this.rng() < 0.6);
      const midi = below ? head.midi - 1 : stepInSet(head.midi, parentPcs(chord), 1);
      const n: Note = { slot: pickupSlot, dur: 1, midi, vel: 0.72, el: head.el, cell: head.cell };
      this.notes.splice(firstNote, 0, n);
      const cell = this.cells.find((c) => c.id === head.cell);
      if (cell) cell.slot = pickupSlot;
      this.remember(head.el);
    }
  }

  private endPhrase() {
    const last = this.notes[this.notes.length - 1];
    if (!last) {
      this.phraseEnd = this.cursor;
      return;
    }
    const chord = this.timeline.chordAt(this.cursor);
    // Land on a chord tone near the last pitch, then either hold it or clip a
    // second one off the beat: the two-note "be-bop" ending.
    const land = this.nearest(last.midi, chordPcs(chord), 0, 1, 4);
    const clipped = this.rng() < 0.65;
    const add = (slot: number, midi: number, dur: number, vel: number) => {
      this.notes.push({ slot, dur, midi, vel, el: last.el, cell: last.cell });
      this.remember(last.el);
      this.p = midi;
      this.cursor = slot + dur;
    };
    if (clipped) {
      add(this.cursor, land, 1, 0.8);
      // An off-beat note belongs to the harmony of the beat it anticipates.
      const next = this.timeline.chordAt(this.cursor + 1);
      add(this.cursor, this.nearest(land, chordPcs(next), -1, 1, 7), 1, 0.95);
    } else add(this.cursor, land, 2 + Math.floor(this.rng() * 2), 0.85);
    const cell = this.cells.find((c) => c.id === last.cell);
    if (cell) cell.end = this.cursor;
    this.phraseEnd = this.cursor;
  }

  // ---------------------------------------------------------- element choice

  /** Weighted choice that also pulls the realised mix toward the target mix. */
  private chooseElement(): Element {
    const total = ELEMENTS.reduce((a, e) => a + Math.max(0, this.weights[e]), 0) || 1;
    const real = this.realised();
    const enough = this.recent.length >= 8;
    return pick(this.rng, ELEMENTS, (e) => {
      const t = Math.max(0, this.weights[e]) / total;
      if (t <= 0) return 0;
      return t * (enough ? Math.exp(6 * (t - real[e])) : 1);
    }) ?? 'scale';
  }

  private emitCell(el: Element, room: number) {
    const built =
      el === 'arp' ? this.buildArpeggio(room) :
      el === 'enc' ? this.buildEnclosure(room) :
      this.buildScale(room);
    const fallback = built ?? this.buildScale(room)!;
    const id = this.nextId++;
    const notes = fallback.notes;
    let end = Math.max(...notes.map((n) => n.slot + n.dur));
    if (Math.round(end) % 2 === 1) {
      // Keep cells beat-aligned: let the last note ring into the next eighth.
      notes[notes.length - 1].dur += 1;
      end += 1;
    }
    for (const n of notes) {
      const note: Note = { ...n, el: fallback.el, cell: id };
      this.notes.push(note);
      this.remember(fallback.el);
    }
    this.cells.push({ id, el: fallback.el, pattern: fallback.pattern.id, label: fallback.label, slot: notes[0].slot, end });
    this.usage[fallback.pattern.id] = (this.usage[fallback.pattern.id] ?? 0) + 1;
    this.p = notes[notes.length - 1].midi;
    this.cursor = Math.max(this.cursor + 2, Math.ceil(end));
    if (this.cursor % 2 === 1) this.cursor++;
    this.steerRegister();
  }

  private remember(el: Element) {
    this.recent.push(el);
    if (this.recent.length > HISTORY) this.recent.shift();
  }

  private steerRegister() {
    const { low, high } = this.opts;
    const mid = (low + high) / 2;
    if (this.p > high - 7) this.dir = -1;
    else if (this.p < low + 7) this.dir = 1;
    else {
      // Bebop lines lean downward; drift back toward the middle.
      const pDown = 0.6 + (this.p - mid) / (high - low);
      this.dir = this.rng() < pDown ? -1 : 1;
    }
  }

  // ------------------------------------------------------------ pitch helpers

  /** Nearest pitch to `ref` in `pcs`, |distance| in [minD, maxD], preferring direction `dir` (0 = either). */
  private nearest(ref: number, pcs: number[], dir: -1 | 0 | 1, minD: number, maxD: number): number {
    const { low, high } = this.opts;
    let best = NaN;
    let bestScore = Infinity;
    for (let m = ref - 12; m <= ref + 12; m++) {
      if (!pcs.includes(mod12(m)) || m < low || m > high) continue;
      const d = Math.abs(m - ref);
      let score = d;
      if (d < minD || d > maxD) score += 20;
      if (dir !== 0 && Math.sign(m - ref) !== dir) score += 6;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return Number.isNaN(best) ? ref : best;
  }

  private vel(slot: number, midi: number) {
    const off = Math.abs(slot % 2 - 1) < 0.01; // swung off-beat: bebop accents these
    const high = (midi - this.opts.low) / (this.opts.high - this.opts.low);
    return Math.min(1, 0.66 + (off ? 0.12 : 0) + high * 0.12 + (this.rng() - 0.5) * 0.08);
  }

  private note(slot: number, midi: number, dur = 1): Omit<Note, 'el' | 'cell'> {
    return { slot, dur, midi, vel: this.vel(slot, midi) };
  }

  // ---------------------------------------------------------------- arpeggio

  private buildArpeggio(room: number): Built | null {
    const start = this.cursor;
    const chord = this.timeline.chordAt(start);
    const span = Math.min(4, room, this.timeline.changeAfter(start) - start);
    const len = span >= 4 ? 4 : 2;
    if (room < 2) return null;
    const stack = def(chord).stack;

    const options: { pat: ArpPattern; pitches: number[]; score: number }[] = [];
    for (const pat of ARPEGGIOS) {
      if (!allows(pat, chord)) continue;
      const rel = pat.degrees.slice(0, len).map((d) => degreeSemitones(d, stack));
      let best: number[] | null = null;
      let bestScore = Infinity;
      for (let oct = 3; oct <= 6; oct++) {
        const base = 12 * oct + chord.root;
        const ps = rel.map((r) => base + r);
        if (Math.min(...ps) < this.opts.low || Math.max(...ps) > this.opts.high) continue;
        const d = ps[0] - this.p;
        let score = Math.abs(d);
        if (d === 0) score += 5;
        if (Math.abs(d) > 5) score += Math.abs(d) - 5; // leaps into a cell cost extra
        // Prefer figures that move with the line's direction.
        const motion = Math.sign(ps[ps.length - 1] - ps[0]);
        if (motion !== 0 && motion !== this.dir) score += 1.5;
        if (score < bestScore) { bestScore = score; best = ps; }
      }
      if (best) options.push({ pat, pitches: best, score: bestScore });
    }
    const choice = pick(this.rng, options, (o) => o.pat.weight * Math.exp(-o.score / 2));
    if (!choice) return null;
    // Rising shapes are often thrown up as a triplet onto the next beat.
    const ps = choice.pitches;
    const rising = len === 4 && ps[3] > ps[2] && ps[2] > ps[1] && ps[1] > ps[0];
    const triplet = rising && this.rng() < 0.65;
    const notes = ps.map((m, i) => triplet && i < 3 ? this.note(start + (i * 2) / 3, m, 2 / 3) : this.note(triplet ? start + 2 : start + i, m));
    if (triplet) notes.push(this.note(start + 3, this.scaleStep(ps[3], chord, ps[3] + 3 > this.opts.high ? -1 : this.dir)));
    const label = `${choice.pat.name}${triplet ? ' (triplet)' : ''} · ${chord.symbol}`;
    return { el: 'arp', pattern: choice.pat, label: len < 4 ? label + ' (½)' : label, notes };
  }

  // --------------------------------------------------------------- enclosure

  private buildEnclosure(room: number): Built | null {
    const start = this.cursor;
    const candidates = ENCLOSURES.filter((p) => {
      const lead = p.moves.length === 2 ? 2 : 4;
      return lead + 1 <= room;
    });
    const tripletOk = room >= 3;
    const pat = pick(this.rng, candidates, (p) => p.weight);
    if (!pat) return this.buildEnclosureSimple(room);

    // Three-note enclosures sometimes go as a triplet on one beat.
    const triplet = pat.moves.length === 3 && tripletOk && this.rng() < 0.65;
    const lead = triplet ? 2 : pat.moves.length === 2 ? 2 : 4;
    const tSlot = start + lead;
    const chord = this.timeline.chordAt(tSlot);
    const target = this.chooseTarget(chord, this.p);
    const moves = pat.moves.map((m) => this.encMove(m, target, chord));
    // Reject degenerate shapes (a neighbour that equals the target or repeats).
    for (let i = 0; i < moves.length; i++) {
      if (moves[i] === target || (i > 0 && moves[i] === moves[i - 1])) return this.buildEnclosureSimple(room);
    }

    const out: Omit<Note, 'el' | 'cell'>[] = [];
    if (triplet) {
      moves.forEach((m, i) => out.push({ slot: start + (i * 2) / 3, dur: 2 / 3, midi: m, vel: 0.7 + (i === 0 ? 0.1 : 0) }));
    } else if (moves.length === 3) {
      // A setup chord tone on the beat, then the enclosure off the beat.
      const cur = this.timeline.chordAt(start);
      const setup = this.nearest(Math.round((this.p + moves[0]) / 2), beatPcs(cur), 0, 1, 5);
      out.push(this.note(start, setup === moves[0] ? this.nearest(moves[0], beatPcs(cur), 0, 2, 5) : setup));
      moves.forEach((m, i) => out.push(this.note(start + 1 + i, m)));
    } else {
      moves.forEach((m, i) => out.push(this.note(start + i, m)));
    }
    out.push({ ...this.note(tSlot, target), vel: 0.86 });
    if (this.rng() < 0.25) out[out.length - 1].dur = 2; // sit on the target
    else if (tSlot + 1 < start + room) out.push(this.note(tSlot + 1, this.scaleStep(target, chord, this.dir)));
    const label = `${pat.name} → ${this.degreeName(target, chord)} of ${chord.symbol}${triplet ? ' (triplet)' : ''}`;
    return { el: 'enc', pattern: pat, label, notes: out };
  }

  private buildEnclosureSimple(room: number): Built | null {
    const pat = ENCLOSURES[0];
    const start = this.cursor;
    const chord = this.timeline.chordAt(start + 2);
    const target = this.chooseTarget(chord, this.p);
    const out = [this.note(start, this.encMove('D+', target, chord)), this.note(start + 1, target - 1)];
    out.push({ ...this.note(start + 2, target), vel: 0.86 });
    if (room >= 4) out.push(this.note(start + 3, this.scaleStep(target, chord, this.dir)));
    return { el: 'enc', pattern: pat, label: `${pat.name} → ${this.degreeName(target, chord)} of ${chord.symbol}`, notes: out };
  }

  private encMove(m: EncMove, target: number, chord: Chord): number {
    const scale = parentPcs(chord);
    switch (m) {
      case 'C+': return target + 1;
      case 'C-': return target - 1;
      case 'D+': return stepInSet(target, scale, 1);
      case 'D-': return stepInSet(target, scale, -1);
      case 'D2+': return stepInSet(stepInSet(target, scale, 1), scale, 1);
    }
  }

  /** A chord tone to aim for: guide tones favoured, close to `ref`, inside the range. */
  private chooseTarget(chord: Chord, ref: number): number {
    const stack = def(chord).stack;
    const opts: { m: number; w: number }[] = [];
    for (const [deg, w] of Object.entries(TARGET_WEIGHTS)) {
      const semis = degreeSemitones(deg, stack);
      for (let m = ref - 8; m <= ref + 8; m++) {
        if (mod12(m - chord.root - semis) !== 0) continue;
        if (m < this.opts.low + 3 || m > this.opts.high - 5) continue;
        const d = m - ref;
        const dirBonus = Math.sign(d) === this.dir ? 1.3 : 1;
        opts.push({ m, w: w * dirBonus * Math.exp(-Math.abs(d) / 3) * (d === 0 ? 0.3 : 1) });
      }
    }
    return pick(this.rng, opts, (o) => o.w)?.m ?? this.nearest(ref, beatPcs(chord), 0, 0, 6);
  }

  private degreeName(midi: number, chord: Chord): string {
    const iv = mod12(midi - chord.root);
    const stack = def(chord).stack.map(mod12);
    const names = ['root', '3rd', '5th', '7th', '9th', '11th', '13th'];
    const i = stack.indexOf(iv);
    if (chord.quality === 'maj' && iv === 9) return '6th';
    if (chord.quality === 'min6' && iv === 9) return '6th';
    return i >= 0 ? names[i] : pitchName(midi);
  }

  private scaleStep(from: number, chord: Chord, dir: 1 | -1) {
    const bebop = def(chord).bebop.map((o) => mod12(chord.root + o));
    return stepInSet(from, bebop, dir);
  }

  // ------------------------------------------------------------------- scale

  private buildScale(room: number): Built | null {
    if (room < 2) return null;
    const start = this.cursor;
    const usable = SCALES.filter((s) => s.steps.length + 1 <= room);
    let pat: ScalePattern;
    if (usable.length) pat = pick(this.rng, usable, (s) => s.weight)!;
    else pat = { ...SCALES[0], steps: [1] };
    const len = Math.min(pat.steps.length + 1, room);
    const { low, high } = this.opts;
    const first = this.timeline.chordAt(start);
    let base = this.dir; // the figure's own direction; turns around at the range limits
    // Begin on a beat tone one step away from the last pitch.
    let m = this.nearest(this.p, beatPcs(first), base, 1, 3);
    const out = [this.note(start, m, pat.triplet ? 2 / 3 : 1)];
    for (let i = 1; i < len; i++) {
      // Triplet figures squeeze notes 0-2 into the first beat.
      const slot = !pat.triplet ? start + i : i < 3 ? start + (i * 2) / 3 : start + i - 1;
      const chord = this.timeline.chordAt(slot);
      const next = (dir: 1 | -1) => {
        const step = this.scaleStep(m, chord, dir);
        if (slot % 2 !== 0) return step;
        // On the beat, lock onto a chord tone if one is in reach. This is what
        // realigns the run after a chord change.
        const tone = stepInSet(m, beatPcs(chord), dir);
        return Math.abs(tone - m) <= 3 ? tone : step;
      };
      const sign = pat.relative ? pat.steps[i - 1] : pat.steps[i - 1] * base;
      let to = next((sign * base) as 1 | -1);
      if (to > high || to < low) {
        base = base === 1 ? -1 : 1;
        to = next((sign * base) as 1 | -1);
      }
      m = to;
      out.push(this.note(slot, m, pat.triplet && i < 3 ? 2 / 3 : 1));
    }
    // Name the direction from the notes themselves.
    const net = Math.sign(out[out.length - 1].midi - out[0].midi);
    const arrow = net > 0 ? ' ↑' : net < 0 ? ' ↓' : '';
    return { el: 'scale', pattern: pat, label: `${pat.name}${arrow} · ${def(first).scaleName} on ${first.symbol}`, notes: out };
  }
}

interface Built {
  el: Element;
  pattern: PatternBase;
  label: string;
  notes: Omit<Note, 'el' | 'cell'>[];
}
