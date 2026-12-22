// The improviser: a continuous eighth-note line built cell by cell.
//
// Each cell is one element (arpeggio, enclosure or scale figure) drawn from
// the pattern library. Cells start on a beat; the generator keeps chord tones
// on beats, voice-leads each cell from the last pitch, steers the register,
// and chooses elements so the *realised* share of notes tracks the target
// mix from the ternary plot.

import {
  ARPEGGIOS, ArpPattern, ELEMENTS, ENCLOSURES, Element, EncMove, PhraseNote,
  PHRASES, PatternBase, PhrasePattern, SCALES, TARGET_WEIGHTS, degreeSemitones,
} from './patterns';
import { Harmony, Heard, thinkIn } from './harmony';
import { beatPcs, chordPcs, isAvoid, mod12, pitchName, scalePcs, stepDown, stepInSet } from './theory';
import { Timeline } from './tunes';

export interface Note {
  slot: number; // eighth-note position (fractional for triplets), absolute
  dur: number; // in slots
  midi: number;
  vel: number; // 0..1
  el: Element;
  cell: number;
  /** The note an enclosure was aiming at. */
  target?: boolean;
  /** A planned landing: the note the line was heading for at a chord change. */
  landing?: boolean;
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
  /** 0 = inside the key, 1 = altered and substituted dominants. */
  colour: number;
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

const allows = (p: PatternBase, c: Heard) => !p.only || p.only.includes(c.quality);

const HISTORY = 64;

export class ImprovGenerator {
  notes: Note[] = [];
  cells: Cell[] = [];
  /** Uses per pattern id, for the pattern-library display. */
  usage: Record<string, number> = {};
  weights: Weights = { arp: 1 / 3, enc: 1 / 3, scale: 1 / 3 };
  opts: GenOptions = { low: 55, high: 82, space: 0.35, colour: 0.3 };

  private cursor: number;
  private p = 67;
  private dir: 1 | -1 = -1;
  private phraseEnd = -1;
  private nextId = 1;
  private recent: Element[] = [];
  readonly harmony: Harmony;
  /** This solo's habits: every player leans on some figures more than others. */
  private taste = new Map<string, number>();
  /** How the last phrase opened, so the next one can answer it. */
  private opening: Figure | null = null;
  private echo = '';
  /** Where the line means to be at each coming chord change: slot -> pitch. */
  private plan = new Map<number, number>();
  /** Figures used so far in this group and in the one before, by offset, for sequences. */
  private figures = { start: -1, now: new Map<number, Figure>(), before: new Map<number, Figure>() };
  private shaped = 0; // notes before this slot already have their dynamics

  constructor(public timeline: Timeline, private rng: Rng = Math.random, startSlot = 0) {
    this.cursor = startSlot;
    this.harmony = new Harmony(timeline, rng);
    for (const p of [...ARPEGGIOS, ...ENCLOSURES, ...SCALES, ...PHRASES]) this.taste.set(p.id, Math.exp((rng() + rng() + rng() - 1.5) * 1.2));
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
    this.harmony.prune(slot);
  }

  generateUntil(slot: number) {
    this.harmony.colour = this.opts.colour;
    let guard = 0;
    while (this.cursor < slot && guard++ < 1000) this.step();
  }

  // ------------------------------------------------------------------ phrasing

  private step() {
    if (this.cursor >= this.phraseEnd) {
      this.startPhrase();
      if (this.phraseEnd - this.cursor < 2) this.endPhrase(); // a one-figure phrase
      return;
    }
    const room = this.phraseEnd - this.cursor;
    if (room < 2) {
      this.endPhrase();
      return;
    }
    if (room >= 6 && this.rng() < 0.6) this.breathe();
    // Now and then leap against the line's direction, then fill the gap.
    if (this.rng() < 0.45) {
      const leap = -this.dir * (6 + Math.floor(this.rng() * 5));
      if (this.p + leap > this.opts.low + 3 && this.p + leap < this.opts.high - 3) this.p += leap;
    }
    this.ensurePlan();
    // In a chain of ii-Vs, answer each one with the last one's figure: a sequence.
    const model = this.sequenceModel();
    this.echo = model?.pattern ?? '';
    this.emitCell(model?.el ?? this.chooseElement(), this.phraseEnd - this.cursor);
    this.echo = '';
    if (this.phraseEnd - this.cursor < 2) this.endPhrase();
    else this.shape();
  }

  // ------------------------------------------------------------------ planning

  /**
   * Sketch the line backwards from the resolution. Every chord change up to the
   * goal of this group (and the next, if this one is nearly over) gets a landing
   * note; the chosen path is the one whose steps are smallest and gently falling.
   */
  private makePlan() {
    const from = this.cursor;
    const stops: number[] = [];
    let pass = this.harmony.pass(from);
    if (pass.goal - from < 6) pass = this.harmony.pass(Math.max(pass.end, pass.goal));
    for (let s = this.timeline.changeAfter(from); s <= pass.goal && stops.length < 8; s = this.timeline.changeAfter(s)) stops.push(s);
    this.plan.clear();
    if (!stops.length) return;

    const { low, high } = this.opts;
    // LANDING follows where Parker's lines meet a new chord: 5th, 3rd and root first.
    const layers = stops.map((s) => {
      const c = this.harmony.at(s);
      const out: { m: number; cost: number }[] = [];
      for (let m = low + 3; m <= high - 3; m++) {
        const iv = mod12(m - c.root);
        const w = c.mode.scale.includes(iv) && !isAvoid(m, c) ? LANDING[iv] ?? 0 : 0;
        // Gumbel noise turns "the best path" into "a good path", new every time.
        if (w > 0) out.push({ m, cost: -Math.log(w) + 0.8 * Math.log(-Math.log(this.rng() * 0.998 + 0.001)) + Math.abs(m - (low + high) / 2) * 0.05 });
      }
      return out;
    });
    const step = (d: number) => Math.abs(d + 1) * 0.28; // cheapest: falling by a step
    let cost = layers[0].map((x) => x.cost + step(x.m - this.p) * 0.5);
    const back: number[][] = [];
    for (let i = 1; i < layers.length; i++) {
      const prev = cost;
      back.push([]);
      cost = layers[i].map((x) => {
        let bi = 0, bc = Infinity;
        layers[i - 1].forEach((y, j) => { const k = prev[j] + step(x.m - y.m); if (k < bc) { bc = k; bi = j; } });
        back[i - 1].push(bi);
        return bc + x.cost;
      });
    }
    let j = cost.indexOf(Math.min(...cost));
    for (let i = layers.length - 1; i >= 0; i--) {
      this.plan.set(stops[i], layers[i][j].m);
      if (i > 0) j = back[i - 1][j];
    }
  }

  private ensurePlan() {
    for (const s of this.plan.keys()) if (s >= this.cursor + 2) return;
    this.makePlan();
  }

  /** How badly a figure misses the plan: 0 = on the landing note, or poised right beside it. */
  private misses(b: Built): number {
    const last = b.notes[b.notes.length - 1];
    const end = last.slot + last.dur;
    let cost = 0;
    let next = Infinity;
    for (const [s, m] of this.plan) {
      if (s < b.notes[0].slot) continue;
      if (s >= end) { next = Math.min(next, s); continue; }
      const n = b.notes.find((x) => Math.abs(x.slot - s) < 0.01);
      if (n?.midi !== m) cost += n ? 0.6 + 0.08 * Math.abs(n.midi - m) : 0.5;
    }
    if (next < Infinity) {
      const d = Math.abs(last.midi - this.plan.get(next)!);
      const time = next - end;
      if (time < 1) cost += d === 0 ? 0.8 : d <= 2 ? 0 : 0.2 * d;
      else cost += Math.max(0, d - 3 - time) * 0.15;
    }
    return cost;
  }

  private sequenceModel(): Figure | null {
    const { group, start } = this.harmony.pass(this.cursor);
    if (!group.chain) return null;
    const before = start === this.figures.start ? this.figures.before : this.figures.now;
    const f = before.get(this.cursor - start);
    return f && this.weights[f.el] > 0 && this.rng() < 0.6 ? f : null;
  }

  /** Break up the eighths: hold the last off-beat note across the next beat. */
  private breathe() {
    const last = this.notes[this.notes.length - 1];
    if (last.slot % 2 !== 1 || last.slot + last.dur !== this.cursor) return;
    // A held note is judged against the harmony it rings into.
    if (this.restful(last.midi, this.harmony.at(this.cursor)) === 0) return;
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
    // Phrases like to finish where the harmony does: stretch or trim to reach a resolution.
    if (this.rng() < 0.6) {
      let best = 0;
      for (let s = this.cursor; s < this.cursor + len * 1.6; s = this.harmony.pass(s).end) {
        const { goal, group } = this.harmony.pass(s);
        if (group.changes.length < 2 || goal < this.cursor + Math.max(4, len * 0.6)) continue;
        if (!best || Math.abs(goal - this.phraseEnd) < Math.abs(best - this.phraseEnd)) best = goal;
      }
      if (best && best <= this.cursor + len * 1.6) this.phraseEnd = best;
    }
    // Re-enter the line from a fresh register now and then.
    if (rest >= 3 && this.rng() < 0.4) this.p = this.opts.low + 8 + Math.floor(this.rng() * (this.opts.high - this.opts.low - 14));
    this.makePlan();
    const firstNote = this.notes.length;
    // Answer the previous phrase by opening with the same figure on the new chord.
    const again = this.opening && this.weights[this.opening.el] > 0 && this.rng() < 0.35 ? this.opening : null;
    this.echo = again?.pattern ?? '';
    this.emitCell(again?.el ?? this.chooseElement(), this.phraseEnd - this.cursor);
    this.echo = '';
    const opened = this.cells[this.cells.length - 1];
    this.opening = { el: opened.el, pattern: opened.pattern };
    if (pickupSlot >= 0 && this.notes.length > firstNote) {
      const head = this.notes[firstNote];
      const chord = this.harmony.at(head.slot);
      const below = head.midi - 1 >= this.opts.low && (head.midi + 3 > this.opts.high || this.rng() < 0.6);
      const midi = below ? head.midi - 1 : stepInSet(head.midi, scalePcs(chord), 1);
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
    const chord = this.harmony.at(this.cursor);
    // Land on a restful note near the last pitch, then either hold it or clip a
    // second one off the beat: the two-note "be-bop" ending.
    const aim = this.plan.get(this.cursor);
    const aimed = aim !== undefined && aim !== last.midi && Math.abs(aim - last.midi) <= 5 && this.restful(aim, chord) > 0;
    const land = aimed ? aim : this.restingNote(last.midi, chord, 5, 0);
    const clipped = this.rng() < 0.65;
    const add = (slot: number, midi: number, dur: number, vel: number) => {
      this.notes.push({ slot, dur, midi, vel, el: last.el, cell: last.cell });
      this.remember(last.el);
      this.p = midi;
      this.cursor = slot + dur;
    };
    const at = this.notes.length;
    if (clipped) {
      add(this.cursor, land, 1, 0.8);
      // An off-beat note belongs to the harmony of the beat it anticipates.
      const next = this.harmony.at(this.cursor + 1);
      add(this.cursor, this.restingNote(land, next, 7, -1), 1, 0.95);
    } else add(this.cursor, land, 2 + Math.floor(this.rng() * 2), 0.85);
    if (aimed) this.notes[at].landing = true;
    const cell = this.cells.find((c) => c.id === last.cell);
    if (cell) cell.end = this.cursor;
    this.phraseEnd = this.cursor;
    this.shape();
  }

  /**
   * How well a phrase can come to rest on a pitch. The weights follow where
   * Parker ends his phrases: 5th, root, 6th and 9th before 3rd and 7th.
   */
  private restful(midi: number, c: Heard): number {
    const iv = mod12(midi - c.root);
    if (!c.mode.scale.includes(iv) || isAvoid(midi, c)) return 0;
    return ({ 7: 23, 0: 16, 9: 13, 2: 12, 4: 9, 3: 8, 10: 6, 11: 2, 6: 2 } as Record<number, number>)[iv] ?? 0;
  }

  private restingNote(from: number, c: Heard, reach: number, dir: -1 | 0): number {
    const opts: number[] = [];
    for (let m = Math.max(this.opts.low, from - reach); m <= Math.min(this.opts.high, from + reach); m++) {
      if (m !== from && (dir === 0 || m < from)) opts.push(m);
    }
    const best = pick(this.rng, opts, (m) => this.restful(m, c) * Math.exp(-Math.abs(m - from) / 4));
    return best ?? this.nearest(from, chordPcs(c), 0, 1, 7);
  }

  /** Dynamics follow the contour: accent the peaks, ghost the valleys. */
  private shape() {
    const N = this.notes;
    for (let i = Math.max(0, N.length - 24); i < N.length - 1; i++) {
      const n = N[i];
      if (n.slot < this.shaped) continue;
      const before = i > 0 && n.slot - N[i - 1].slot < 3 ? n.midi - N[i - 1].midi : 1;
      const after = N[i + 1].slot - n.slot < 3 ? N[i + 1].midi - n.midi : -1;
      let v = before > 0 && after < 0 ? 0.92 : before < 0 && after > 0 ? 0.48 : before < 0 ? 0.78 : 0.68;
      if (n.dur > 1.4) v = Math.max(v, 0.8);
      n.vel = v + (this.rng() - 0.5) * 0.08;
      this.shaped = n.slot + 0.01;
    }
  }

  private weigh(p: PatternBase): number {
    return p.weight * (this.taste.get(p.id) ?? 1) * (p.id === this.echo ? 50 : 1);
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
    // Improvise several versions of the figure and keep one that serves the plan.
    const tries: Built[] = [];
    for (let i = 0; i < 12; i++) {
      const b = el === 'arp' ? this.buildArpeggio(room) : el === 'enc' ? this.buildEnclosure(room) : this.buildScale(room);
      if (b) tries.push(b);
    }
    const fallback = pick(this.rng, tries, (b) => Math.exp(-2.5 * this.misses(b))) ?? this.buildScale(room)!;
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
      if (this.plan.get(n.slot) === n.midi) note.landing = true;
      this.notes.push(note);
      this.remember(fallback.el);
    }
    this.cells.push({ id, el: fallback.el, pattern: fallback.pattern.id, label: fallback.label, slot: notes[0].slot, end });
    const { start: gs } = this.harmony.pass(this.cursor);
    if (gs !== this.figures.start) this.figures = { start: gs, now: new Map(), before: this.figures.now };
    this.figures.now.set(this.cursor - gs, { el: fallback.el, pattern: fallback.pattern.id });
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
    const chord = this.harmony.at(start);
    const span = Math.min(4, room, this.timeline.changeAfter(start) - start);
    const len = span >= 4 ? 4 : 2;
    if (room < 2) return null;
    const stack = chord.mode.stack;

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
        const aim = this.plan.get(start);
        let score = Math.abs(d);
        if (aim !== undefined && ps[0] === aim) score = Math.min(score, 1);
        if (d === 0) score += 5;
        if (Math.abs(d) > 5) score += Math.abs(d) - 5; // leaps into a cell cost extra
        // Prefer figures that move with the line's direction.
        const motion = Math.sign(ps[ps.length - 1] - ps[0]);
        if (motion !== 0 && motion !== this.dir) score += 1.5;
        if (score < bestScore) { bestScore = score; best = ps; }
      }
      if (best) options.push({ pat, pitches: best, score: bestScore });
    }
    const choice = pick(this.rng, options, (o) => this.weigh(o.pat) * Math.exp(-o.score / 2));
    if (!choice) return null;
    // Rising shapes are often thrown up as a triplet onto the next beat.
    const ps = choice.pitches;
    const rising = len === 4 && ps[3] > ps[2] && ps[2] > ps[1] && ps[1] > ps[0];
    const triplet = rising && this.rng() < 0.8;
    const notes = ps.map((m, i) => triplet && i < 3 ? this.note(start + (i * 2) / 3, m, 2 / 3) : this.note(triplet ? start + 2 : start + i, m));
    if (triplet) notes.push(this.note(start + 3, stepDown(ps[3], chord, false)));
    const label = `${choice.pat.name}${triplet ? ' (triplet)' : ''} · ${pretty(chord)}`;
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
    const pat = pick(this.rng, candidates, (p) => this.weigh(p));
    if (!pat) return this.buildEnclosureSimple(room);

    // Three-note enclosures sometimes go as a triplet on one beat.
    const triplet = pat.moves.length === 3 && tripletOk && this.rng() < 0.65;
    const lead = triplet ? 2 : pat.moves.length === 2 ? 2 : 4;
    const tSlot = start + lead;
    const chord = this.harmony.at(tSlot);
    const target = this.chooseTarget(chord, this.p, tSlot);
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
      const cur = this.harmony.at(start);
      const setup = this.nearest(Math.round((this.p + moves[0]) / 2), beatPcs(cur), 0, 1, 5);
      out.push(this.note(start, setup === moves[0] ? this.nearest(moves[0], beatPcs(cur), 0, 2, 5) : setup));
      moves.forEach((m, i) => out.push(this.note(start + 1 + i, m)));
    } else {
      moves.forEach((m, i) => out.push(this.note(start + i, m)));
    }
    out.push({ ...this.note(tSlot, target), target: true });
    if (this.rng() < 0.25) out[out.length - 1].dur = 2; // sit on the target
    else if (tSlot + 1 < start + room) out.push(this.note(tSlot + 1, this.moveOn(target, chord, out[out.length - 2].midi)));
    const label = `${pat.name} → ${this.degreeName(target, chord)} of ${chord.symbol}${triplet ? ' (triplet)' : ''}`;
    return { el: 'enc', pattern: pat, label, notes: out };
  }

  private buildEnclosureSimple(room: number): Built | null {
    const pat = ENCLOSURES[0];
    const start = this.cursor;
    const chord = this.harmony.at(start + 2);
    const target = this.chooseTarget(chord, this.p, start + 2);
    const out = [this.note(start, this.encMove('D+', target, chord)), this.note(start + 1, target - 1)];
    out.push({ ...this.note(start + 2, target), target: true });
    if (room >= 4) out.push(this.note(start + 3, this.moveOn(target, chord, out[out.length - 2].midi)));
    return { el: 'enc', pattern: pat, label: `${pat.name} → ${this.degreeName(target, chord)} of ${chord.symbol}`, notes: out };
  }

  private encMove(m: EncMove, target: number, chord: Heard): number {
    const scale = scalePcs(chord);
    switch (m) {
      case 'C+': return target + 1;
      case 'C-': return target - 1;
      case 'D+': return stepInSet(target, scale, 1);
      case 'D-': return stepInSet(target, scale, -1);
      case 'D2+': return stepInSet(stepInSet(target, scale, 1), scale, 1);
    }
  }

  /** A chord tone to aim for: guide tones favoured, close to `ref`, inside the range. */
  private chooseTarget(chord: Heard, ref: number, slot: number): number {
    const aim = this.plan.get(slot);
    if (aim !== undefined && Math.abs(aim - ref) <= 8 && aim <= this.opts.high - 5) return aim;
    const stack = chord.mode.stack;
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

  private degreeName(midi: number, chord: Heard): string {
    const iv = mod12(midi - chord.root);
    const stack = chord.mode.stack.map(mod12);
    const names = ['root', '3rd', '5th', '7th', '9th', '11th', '13th'];
    const i = stack.indexOf(iv);
    if (['ionian', 'lydian'].includes(chord.mode.name) && iv === 9) return '6th';
    if (chord.quality === 'min6' && iv === 9) return '6th';
    return i >= 0 ? names[i] : pitchName(midi);
  }

  /** After an enclosure resolves: fall away by step, or open upwards by a chord tone. */
  private moveOn(target: number, chord: Heard, justLeft: number): number {
    const up = stepInSet(target, chordPcs(chord), 1);
    const canRise = up <= this.opts.high && up - target >= 3;
    let down = stepDown(target, chord, false);
    if (down === justLeft) down = stepInSet(down, scalePcs(chord), -1); // don't fall back onto the approach note
    if (down < this.opts.low) return up;
    return canRise && (this.dir === 1 || this.rng() < 0.35) ? up : down;
  }

  // ------------------------------------------------------------------- scale

  private buildScale(room: number): Built | null {
    if (room < 2) return null;
    const start = this.cursor;
    const { low, high } = this.opts;
    const first = this.harmony.at(start);
    const key = thinkIn(first);
    // A run with prescribed notes only makes sense while its scale lasts.
    const until = this.scaleUntil(start);
    const usable = SCALES.filter((s) => s.steps.length + (s.triplet ? 0 : 1) <= room && (!s.over || (key && s.over.includes(key.kind) && start + s.steps.length < until)));
    // A stock phrase needs the line to be at its starting degree already.
    const phrases = this.phrasesAt(start, room);
    const loose = usable.reduce((a, s) => a + this.weigh(s), 0);
    const stock = phrases.reduce((a, f) => a + f.w, 0);
    if (this.rng() * (loose + stock) < stock) return pick(this.rng, phrases, (f) => f.w)!.build();
    const pat = pick(this.rng, usable, (s) => this.weigh(s)) ?? { ...SCALES[0], steps: [-1 as const] };
    const count = pat.steps.length + 1;

    // Descents need headroom: from low down, leap up first and run from there.
    const falls = pat.steps[pat.steps.length - 1] !== 1;
    let from = this.p;
    if (falls && from - low < count + 3) from += 7 + Math.floor(this.rng() * 5);
    if (!falls && high - from < 7) from -= 7;
    let m = this.nearest(from, beatPcs(first), falls ? -1 : 1, 1, 3);
    const aim = this.plan.get(start);
    if (pat.from && key) m = this.nearest(from, pat.from.map((o) => mod12(key.root + o)), 0, 0, 12);
    else if (aim !== undefined && Math.abs(aim - this.p) <= 7) m = aim;
    else if (pat.steps[0] === 'c') {
      // Fall by half steps through a third, from one chord tone to the next.
      const tones = beatPcs(first);
      const heads = [m, stepInSet(m, tones, -1), stepInSet(m, tones, 1)].filter((x) => [3, 4].includes(x - stepInSet(x, tones, -1)) && x - 3 >= low && x <= high);
      m = heads[0] ?? m;
    }
    const out = [this.note(start, m, pat.triplet ? 2 / 3 : 1)];
    for (let i = 1; i < count; i++) {
      // Triplet figures squeeze notes 0-2 into the first beat.
      const slot = !pat.triplet ? start + i : i < 3 ? start + (i * 2) / 3 : start + i - 1;
      const chord = this.harmony.at(slot);
      const onBeat = slot % 2 === 0;
      const step = pat.steps[i - 1];
      const mode = scalePcs(chord);
      let to = step === 'm' ? stepInSet(m, mode, -1) : step === 'over' ? stepInSet(stepInSet(m, mode, -1), mode, -1)
        : step === 'h' ? this.extraNote(out.map((n) => n.midi), mode, onBeat) : pat.triplet && i === 2 && pat.steps[0] === 1 ? out[0].midi : step === 'c' ? m - 1 : step === -1 ? stepDown(m, chord, onBeat && !pat.triplet)
        : step === 't' ? stepInSet(m, chordPcs(chord), 1) : step === 'leap' ? stepInSet(m + 5, chordPcs(chord), 1) : stepInSet(m, scalePcs(chord), 1);
      if (!pat.over && step === 1 && onBeat && isAvoid(to, chord)) to = stepInSet(to, scalePcs(chord), 1); // step over it
      const land = this.plan.get(slot);
      if (!pat.over && land !== undefined && land !== m && Math.abs(land - m) <= 4 && (step === 1 || step === -1 || step === 't')) to = land;
      if (pat.over && (to > high || to < low)) return null; // no room to finish it as written
      if (to > high) to = stepDown(m, chord, onBeat);
      if (to < low) to = stepInSet(m, chordPcs(chord), 1);
      m = to;
      out.push(this.note(slot, m, pat.triplet && i < 3 ? 2 / 3 : 1));
    }
    return { el: 'scale', pattern: pat, label: `${pat.name} · ${pretty(first)}`, notes: out };
  }

  /**
   * Harris's chromatic scale, downwards. Mode notes fall on the beat; between two
   * of them goes the half step, or, if there is no room for one, the mode note above.
   */
  private extraNote(line: number[], mode: number[], onBeat: boolean): number {
    if (onBeat) return stepInSet(line[line.length - 2], mode, -1);
    const m = line[line.length - 1];
    return stepInSet(m, mode, -1) === m - 1 ? stepInSet(m, mode, 1) : m - 1;
  }

  /** How long the harmony stays in one scale from here; a whole ii-V counts as one. */
  private scaleUntil(start: number): number {
    const key = thinkIn(this.harmony.at(start));
    let until = this.timeline.changeAfter(start);
    while (until < start + 16) {
      const k = thinkIn(this.harmony.at(until));
      if (!key || k?.root !== key.root || k.kind !== key.kind) break;
      until = this.timeline.changeAfter(until);
    }
    return until;
  }

  /** The 5-4-3-2 phrases that can start here, from where the line already is. */
  private phrasesAt(start: number, room: number): { w: number; build: () => Built }[] {
    const key = thinkIn(this.harmony.at(start));
    if (!key) return [];
    const until = this.scaleUntil(start);
    const out: { w: number; build: () => Built }[] = [];
    for (const pat of PHRASES) {
      const line = pat.line[key.kind];
      if (!line) continue;
      for (const up of pat.pivot === undefined ? [0] : [0, 12]) {
        for (let root = 36 + key.root; root <= 96; root += 12) {
          const w = this.weigh(pat) * this.fits(pat, line, root, up, start, Math.min(room, until - start + 1));
          if (w > 0) out.push({ w, build: () => this.playPhrase(pat, line, root, up, start, room, key.kind) });
        }
      }
    }
    return out;
  }

  private fits(pat: PhrasePattern, line: PhraseNote[], root: number, up: number, start: number, span: number): number {
    const at = root + (line[0] as number);
    const far = Math.abs(at - this.p);
    // After a rest the line may re-enter anywhere nearby.
    const prev = this.notes[this.notes.length - 1];
    if (far > (!prev || start - prev.slot - prev.dur >= 3 ? 12 : 5)) return 0;
    const all = line.flatMap((x, i) => [x].flat().map((n) => root + n + (pat.pivot !== undefined && i >= pat.pivot ? up : 0)));
    if (Math.min(...all) < this.opts.low || Math.max(...all) > this.opts.high) return 0;
    const slots = line.reduce((a: number, x) => a + (Array.isArray(x) ? 2 : 1), 0);
    if (slots > span) return 0;
    // The last note may be the first of the next chord, if that chord welcomes it.
    const end = this.harmony.at(start + slots - 1);
    const last = all[all.length - 1];
    if (!scalePcs(end).includes(mod12(last)) || isAvoid(last, end)) return 0;
    return Math.exp(-far / 4) * (far === 0 ? 0.4 : 1);
  }

  private playPhrase(pat: PhrasePattern, line: PhraseNote[], root: number, up: number, start: number, room: number, kind: string): Built {
    const notes: Omit<Note, 'el' | 'cell'>[] = [];
    let slot = start;
    line.forEach((x, i) => {
      const base = root + (pat.pivot !== undefined && i >= pat.pivot ? up : 0);
      if (Array.isArray(x)) {
        x.forEach((n, j) => notes.push(this.note(slot + (j * 2) / 3, base + n, 2 / 3)));
        slot += 2;
      } else notes.push(this.note(slot++, base + x));
    });
    // Carry on from a landing on the beat, as after an enclosure.
    const last = notes[notes.length - 1];
    if (last.slot % 2 === 0 && last.slot + 2 <= start + room && this.rng() < 0.7) {
      const chord = this.harmony.at(last.slot);
      notes.push(this.note(last.slot + 1, this.moveOn(last.midi, chord, notes[notes.length - 2].midi)));
    }
    const name = pitchName(mod12(root)) + { major: '', dominant: '7', minor: 'm' }[kind];
    return { el: 'scale', pattern: pat, label: `Barry Harris, ${pat.name} · in ${name}`, notes };
  }
}

/** "G7 mixolydian", "D♭7 over G7 lydian dominant" */
const pretty = (c: Heard) => `${c.symbol} ${c.mode.name}`;

interface Figure {
  el: Element;
  pattern: string;
}

/** How attractive each interval above the root is as the first note on a new chord. */
const LANDING: Record<number, number> = { 7: 20, 4: 17, 3: 15, 0: 14, 10: 10, 9: 9, 2: 8, 1: 5, 8: 5, 11: 4, 6: 3 };

interface Built {
  el: Element;
  pattern: PatternBase;
  label: string;
  notes: Omit<Note, 'el' | 'cell'>[];
}
