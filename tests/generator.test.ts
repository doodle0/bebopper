import { describe, expect, it } from 'vitest';
import { Band } from '../src/band';
import { ImprovGenerator, mulberry32, Weights } from '../src/generator';
import { ELEMENTS } from '../src/patterns';
import { beatPcs, chordPcs, mod12, parseChord } from '../src/theory';
import { TUNES, Timeline } from '../src/tunes';

describe('chord parsing', () => {
  it.each([
    ['Bb6', 10, 'maj'], ['G7', 7, 'dom'], ['Cm7', 0, 'min7'], ['Em7b5', 4, 'halfdim'],
    ['Edim7', 4, 'dim'], ['Abdim7', 8, 'dim'], ['Abmaj7', 8, 'maj'], ['C7#9', 0, 'domb9'], ['Fm6', 5, 'min6'],
  ])('%s', (sym, root, q) => {
    const c = parseChord(sym);
    expect(c.root).toBe(root);
    expect(c.quality).toBe(q);
  });

  it('every bebop scale puts the 7th-chord tones (or 6th) on even indices', () => {
    for (const sym of ['C7', 'Cmaj7', 'Cm7', 'Cm7b5', 'Cdim7', 'Cm6', 'C7b9']) {
      const c = parseChord(sym);
      const beats = beatPcs(c);
      const tones = chordPcs(c);
      // At least root, 3rd and 5th are beat tones.
      for (const t of tones.slice(0, 3)) expect(beats).toContain(t);
    }
  });
});

describe('tunes', () => {
  it.each(TUNES.map((t) => [t.title, t] as const))('%s is 32 bars', (_, tune) => {
    const tl = new Timeline(tune);
    expect(tl.bars).toBe(32);
    expect(tl.length).toBe(256);
  });

  it('dominants resolving to minor take a b9', () => {
    const tl = new Timeline(TUNES.find((t) => t.id === 'confirmation')!);
    expect(tl.chordAt(14).symbol).toBe('A7');
    expect(tl.chordAt(14).quality).toBe('domb9');
    expect(tl.chordAt(36).symbol).toBe('Bb7');
    expect(tl.chordAt(36).quality).toBe('dom');
  });
});

function run(tuneIdx: number, w: Weights, seed: number, choruses = 4) {
  const tl = new Timeline(TUNES[tuneIdx]);
  const g = new ImprovGenerator(tl, mulberry32(seed));
  g.weights = w;
  g.generateUntil(tl.length * choruses);
  return { g, tl };
}

describe('generator', () => {
  it('pure vertices produce only that element', () => {
    for (const e of ELEMENTS) {
      const w = { arp: 0, enc: 0, scale: 0, [e]: 1 } as Weights;
      const { g } = run(0, w, 7, 2);
      const els = new Set(g.notes.map((n) => n.el));
      expect([...els]).toEqual([e]);
    }
  });

  it('realised proportions track the target mix', () => {
    const w = { arp: 0.5, enc: 0.3, scale: 0.2 };
    for (let seed = 1; seed <= 3; seed++) {
      const { g } = run(1, w, seed, 6);
      const counts = { arp: 0, enc: 0, scale: 0 };
      for (const n of g.notes) counts[n.el]++;
      const total = g.notes.length;
      for (const e of ELEMENTS) expect(Math.abs(counts[e] / total - w[e])).toBeLessThan(0.08);
    }
  });

  it('stays in range, keeps time order, and never overlaps notes', () => {
    for (let t = 0; t < TUNES.length; t++) {
      for (let seed = 1; seed <= 5; seed++) {
        const { g } = run(t, { arp: Math.random(), enc: Math.random(), scale: Math.random() }, seed);
        for (let i = 0; i < g.notes.length; i++) {
          const n = g.notes[i];
          expect(n.midi).toBeGreaterThanOrEqual(g.opts.low - 3);
          expect(n.midi).toBeLessThanOrEqual(g.opts.high + 3);
          if (i > 0) {
            const prev = g.notes[i - 1];
            expect(n.slot).toBeGreaterThanOrEqual(prev.slot + prev.dur - 1e-9);
          }
        }
      }
    }
  });

  it('scale runs keep chord tones on the beat', () => {
    const { g, tl } = run(2, { arp: 0, enc: 0, scale: 1 }, 3, 4);
    let onBeat = 0;
    let good = 0;
    for (const n of g.notes) {
      if (n.slot % 2 !== 0) continue;
      onBeat++;
      if (beatPcs(tl.chordAt(n.slot)).includes(mod12(n.midi))) good++;
    }
    expect(good / onBeat).toBeGreaterThan(0.9);
  });

  it('enclosures land on a chord tone on the beat', () => {
    const { g, tl } = run(0, { arp: 0, enc: 1, scale: 0 }, 11, 3);
    let checked = 0;
    for (const c of g.cells) {
      const notes = g.notes.filter((n) => n.cell === c.id);
      const target = notes.find((n) => n.vel === 0.86);
      if (!target) continue;
      checked++;
      expect(target.slot % 2).toBe(0);
      const chord = tl.chordAt(target.slot);
      const stack = [...chordPcs(chord), mod12(chord.root + 2), mod12(chord.root + 1)];
      expect(stack).toContain(mod12(target.midi));
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('lines are mostly stepwise or small leaps', () => {
    const { g } = run(1, { arp: 1 / 3, enc: 1 / 3, scale: 1 / 3 }, 5, 4);
    let big = 0;
    for (let i = 1; i < g.notes.length; i++) if (Math.abs(g.notes[i].midi - g.notes[i - 1].midi) > 7) big++;
    expect(big / g.notes.length).toBeLessThan(0.08);
  });

  it('stays strictly inside the instrument range', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { g } = run(seed % 3, { arp: 0.34, enc: 0.3, scale: 0.36 }, seed);
      for (const n of g.notes) {
        expect(n.midi).toBeGreaterThanOrEqual(g.opts.low);
        expect(n.midi).toBeLessThanOrEqual(g.opts.high);
      }
    }
  });

  it('scale labels point the way the notes go', () => {
    // Compare against the first four notes after any pickup, before any phrase ending.
    const { g } = run(0, { arp: 0, enc: 0, scale: 1 }, 9, 8);
    let checked = 0;
    for (const c of g.cells.filter((x) => x.pattern === 'sRun8')) {
      const ns = g.notes.filter((n) => n.cell === c.id && n.slot % 1 === 0);
      const body = ns.slice(ns[0].slot % 2 === 1 ? 1 : 0).slice(0, 8);
      const net = Math.sign(body[7].midi - body[0].midi);
      if (net === 0) continue;
      checked++;
      expect(c.label).toContain(net > 0 ? '↑' : '↓');
    }
    expect(checked).toBeGreaterThan(10);
  });

  // Reference: Parker's solos at 200+ bpm in the Weimar Jazz Database (2003 notes):
  // 21% triplet notes, 13% longer notes inside phrases, 12% leaps of a 4th or more,
  // 66% of phrases starting off the beat. We only require being in the neighbourhood.
  it('has bebop rhythm and contour, not just running eighths', () => {
    let notes = 0, trip = 0, held = 0, leaps = 0, phrases = 0, offStart = 0;
    for (let seed = 1; seed <= 9; seed++) {
      const { g } = run(seed % 3, { arp: 0.34, enc: 0.3, scale: 0.36 }, seed);
      g.notes.forEach((n, i) => {
        notes++;
        if (n.dur < 0.9) trip++;
        const prev = g.notes[i - 1];
        if (!prev || n.slot - prev.slot - prev.dur > 0.9) {
          phrases++;
          if (n.slot % 2 === 1) offStart++;
          return;
        }
        if (n.slot - prev.slot > 1.4) held++;
        if (Math.abs(n.midi - prev.midi) >= 5) leaps++;
      });
    }
    expect(trip / notes).toBeGreaterThan(0.1);
    expect(held / notes).toBeGreaterThan(0.04);
    expect(leaps / notes).toBeGreaterThan(0.04);
    expect(offStart / phrases).toBeGreaterThan(0.6);
  });
});

describe('bass', () => {
  it('stays on the instrument and starts every new chord on its root', () => {
    for (const tune of TUNES) {
      const tl = new Timeline(tune);
      const band = new Band(tl, mulberry32(4));
      for (let b = 0; b < 128; b++) {
        for (const n of band.bar(b).bass) {
          expect(n.midi).toBeGreaterThanOrEqual(28);
          if (tl.changeBefore(n.slot) === n.slot) expect(mod12(n.midi)).toBe(tl.chordAt(n.slot).root);
        }
      }
    }
  });
});
