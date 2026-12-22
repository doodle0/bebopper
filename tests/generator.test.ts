import { describe, expect, it } from 'vitest';
import { Band } from '../src/band';
import { ImprovGenerator, mulberry32, Weights } from '../src/generator';
import { ARPEGGIOS, ELEMENTS, PHRASES, SCALES, ScaleKind } from '../src/patterns';
import { analyse } from '../src/analysis';
import { Harmony, thinkIn } from '../src/harmony';
import { EIGHT_NOTE, MODES, isAvoid, mod12, parseChord, stepDown } from '../src/theory';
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

  it('running down a mixolydian mode yields the dominant bebop scale', () => {
    const c = { ...parseChord('C7'), mode: MODES.mixolydian };
    const line = [72];
    for (let i = 1; i < 8; i++) line.push(stepDown(line[i - 1], c, i % 2 === 0));
    expect(line.map(mod12)).toEqual([0, 11, 10, 9, 7, 5, 4, 2]);
  });

  it('modes contain their own beat tones, and never rest on an avoid note', () => {
    for (const m of Object.values(MODES)) {
      for (const b of m.beat) expect(m.scale).toContain(b);
      for (const a of m.avoid) {
        expect(m.scale).toContain(a);
        expect(m.beat).not.toContain(a);
        expect(m.stack.map(mod12)).not.toContain(a);
      }
    }
  });
});

describe('harmonic analysis', () => {
  const read = (id: string) => analyse(new Timeline(TUNES.find((t) => t.id === id)!))
    .map((g) => `${g.start / 8 + 1} ${g.label}: ${g.changes.map((c) => c.numeral).join(' ')}`);

  it('Rhythm Changes', () => {
    expect(read('rhythm').slice(0, 9)).toEqual([
      '1 turnaround: I VI7 ii V7', '3 turnaround: iii VI7 ii V7', '5 ii-V in E♭: ii V7', '6 backdoor: IV7 ♭VII7',
      '7 turnaround: iii VI7 ii V7', '9 turnaround: I VI7 ii V7', '11 turnaround: iii VI7 ii V7', '13 ii-V in E♭: ii V7', '14 backdoor: IV7 ♭VII7',
    ]);
    expect(read('rhythm').slice(9, 11)).toEqual(['15 ii-V-I: ii V7 I', '17 cycle of fifths: III7 VI7 II7 V7']);
  });

  it('Confirmation', () => {
    expect(read('confirmation')).toEqual(expect.arrayContaining([
      '2 ii-V in D minor: iiø V7', '3 ii-V in C: ii V7', '4 ii-V in B♭: ii V7', '6 ii-V in G: ii V7', '8 ii-V-I: ii V7 I',
      '14 turnaround: iii VI7 ii V7', '17 ii-V-I in B♭: ii V7 I', '21 ii-V-I in D♭: ii V7 I',
    ]));
  });

  it('Donna Lee', () => {
    expect(read('donnalee')).toEqual(expect.arrayContaining([
      '5 ii-V-I: ii V7 I', '8 ii-V-I in D♭: ii V7 I', '10 backdoor: iv ♭VII7', '21 V-i in F minor: V7 i', '29 turnaround: I VI7 ii V7',
    ]));
  });

  it('groups tile the form without gaps', () => {
    for (const t of TUNES) {
      let at = 0;
      for (const g of analyse(new Timeline(t))) { expect(g.start).toBe(at); at = g.end; }
      expect(at).toBe(256);
    }
  });

  it('one idea covers the whole group', () => {
    const tl = new Timeline(TUNES.find((t) => t.id === 'confirmation')!);
    const h = new Harmony(tl, mulberry32(3));
    h.colour = 1;
    let throughout = 0;
    for (let c = 0; c < 40; c++) {
      const s = c * 256 + 128; // Cm7 | F7 | B♭
      if (h.pass(s).idea !== 'V throughout') continue;
      throughout++;
      expect(h.at(s).root).toBe(5);
      expect(h.at(s).mode).toBe(h.at(s + 8).mode);
    }
    expect(throughout).toBeGreaterThan(2);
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

  it('enclosures land on a chord tone on the beat', () => {
    const { g } = run(0, { arp: 0, enc: 1, scale: 0 }, 11, 3);
    let checked = 0;
    for (const c of g.cells) {
      const notes = g.notes.filter((n) => n.cell === c.id);
      const target = notes.find((n) => n.target);
      if (!target) continue;
      checked++;
      expect(target.slot % 2).toBe(0);
      const chord = g.harmony.at(target.slot);
      expect(chord.mode.scale.map((o) => mod12(chord.root + o))).toContain(mod12(target.midi));
      expect(isAvoid(target.midi, chord)).toBe(false);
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

  it('climbs by arpeggio and falls by scale', () => {
    let up = 0, down = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { g } = run(seed % 3, { arp: 0.34, enc: 0.3, scale: 0.36 }, seed);
      const iv = g.notes.slice(1).map((n, i) => n.midi - g.notes[i].midi);
      for (let i = 0; i + 2 < iv.length; i++) {
        const three = iv.slice(i, i + 3).join();
        if (three === '1,1,1' || three === '1,1,2') up++;
        if (three === '-1,-1,-1' || three === '-1,-1,-2') down++;
      }
    }
    expect(down).toBeGreaterThan(up * 5);
  });

  it('never holds an avoid note, or ends a phrase on one', () => {
    for (let seed = 1; seed <= 9; seed++) {
      const { g } = run(seed % 3, { arp: 0.34, enc: 0.3, scale: 0.36 }, seed);
      g.notes.forEach((n, i) => {
        const next = g.notes[i + 1];
        if (!next || (next.slot - n.slot - n.dur < 0.9 && n.dur < 2.5)) return;
        // Off-beat notes belong to the beat they anticipate.
        expect(isAvoid(n.midi, g.harmony.at(n.slot + (n.slot % 2)))).toBe(false);
      });
    }
  });

  it('reaches its planned landing notes', () => {
    let hit = 0, all = 0;
    for (let seed = 1; seed <= 9; seed++) {
      const { g, tl } = run(seed % 3, { arp: 0.3, enc: 0.1, scale: 0.6 }, seed);
      for (const n of g.notes) if (n.slot % 2 === 0 && tl.changeBefore(n.slot) === n.slot) { all++; if (n.landing) hit++; }
    }
    expect(hit / all).toBeGreaterThan(0.5);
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

describe('Barry Harris', () => {
  const NAMES = ['C', 'Db', 'D', 'D#', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  // C-based spellings, as given by barryharrismethod.com (5.3, 5.6, 6.8, 6.10, 9.x) and Chris Parks's lessons.
  const spell = (id: string, kind: ScaleKind) => PHRASES.find((p) => p.id === id)!.line[kind]!.flat().map((n) => NAMES[mod12(n)]).join(' ');

  it('the phrases are spelled as he taught them', () => {
    expect(spell('h5', 'major')).toBe('G B C F E');
    expect(spell('h5', 'minor')).toBe('G B C F D#');
    expect(spell('h4', 'major')).toBe('G F D D# E');
    expect(spell('h2', 'major')).toBe('E D B C Db D');
    expect(spell('h2', 'dominant')).toBe('E D Bb B C');
    expect(spell('h43', 'dominant')).toBe('G F D D# E G Bb D');
    expect(spell('h5432', 'major')).toBe('G B C F D D# E G B D B C Db D');
  });

  it('every eight-note scale in the library is the one the line really runs down', () => {
    for (const s of EIGHT_NOTE) {
      const chord = { ...parseChord('C7'), mode: s.mode };
      const root = 72 + s.offset;
      const line = [root + s.beat[0]];
      for (let i = 1; i < 8; i++) line.push(stepDown(line[i - 1], chord, i % 2 === 0));
      const rel = line.map((m) => mod12(m - root));
      expect([...rel].sort((a, b) => a - b), s.name).toEqual(s.notes);
      expect(rel.filter((_, i) => i % 2 === 0).sort((a, b) => a - b), s.name).toEqual(s.beat);
    }
  });

  const solos = Array.from({ length: 30 }, (_, i) => run(i % 3, { arp: 0.25, enc: 0.2, scale: 0.55 }, i + 1).g);
  const played = (id: string) => solos.flatMap((g) => g.cells.filter((c) => c.pattern === id).map((c) => ({ g, c, notes: g.notes.filter((n) => n.cell === c.id && n.slot >= Math.ceil(c.slot / 2) * 2) })));

  it('plays each phrase intact, in the scale of the moment', () => {
    for (const p of PHRASES) {
      const uses = played(p.id);
      expect(uses.length, p.id).toBeGreaterThan(0);
      for (const { g, notes } of uses) {
        const key = thinkIn(g.harmony.at(notes[0].slot))!;
        const want = p.line[key.kind]!.flat().map((n) => mod12(key.root + n));
        expect(notes.slice(0, want.length).map((n) => mod12(n.midi)), p.id).toEqual(want);
      }
    }
  });

  it('follows the half-step rules', () => {
    // Without the notes that end a phrase, which are added to its last figure.
    const line = (id: string) => played(id).map(({ g, notes }) =>
      notes.slice(0, SCALES.find((s) => s.id === id)!.steps.length + 1).map((n) => NAMES[mod12(n.midi - thinkIn(g.harmony.at(notes[0].slot))!.root)]).join(' '));
    expect(new Set(line('hThree'))).toEqual(new Set(['E D# D Db C B Bb A']));
    expect(line('hNone')).toEqual(expect.arrayContaining(['D C Bb A G F']));
    expect(line('hAbove')).toContain('C D B A G F E D');
    expect(new Set(line('hAbove')).size).toBe(1);
    const runs = line('hChrom');
    expect(runs).toContain('C B Bb C A Ab G F#'); // dominant
    for (const r of runs.filter((x) => x.startsWith('C'))) expect(['C B Bb C A Ab G F#', 'C D B Bb A Ab G F#']).toContain(r);
  });

  it('every pattern in the library gets played', () => {
    for (const p of [...ARPEGGIOS, ...SCALES, ...PHRASES]) expect(played(p.id).length, p.id).toBeGreaterThan(0);
  });
});

describe('piano', () => {
  it('agrees with the soloist about the 9th and 13th of every dominant', () => {
    for (const tune of TUNES) {
      const tl = new Timeline(tune);
      const g = new ImprovGenerator(tl, mulberry32(5));
      g.opts.colour = 1;
      g.generateUntil(tl.length * 4);
      const band = new Band(tl, g.harmony, mulberry32(5));
      for (let b = 0; b < 128; b++) for (const hit of band.bar(b).comp) {
        if (hit.slot % 2 || !tl.chordAt(hit.slot).quality.startsWith('dom')) continue;
        const h = g.harmony.at(hit.slot);
        const ok = h.mode.stack.map((o) => mod12(h.root + o));
        for (const m of hit.midis) expect(ok).toContain(mod12(m));
      }
    }
  });
});

describe('bass', () => {
  it('stays on the instrument and starts every new chord on its root', () => {
    for (const tune of TUNES) {
      const tl = new Timeline(tune);
      const band = new Band(tl, new Harmony(tl, mulberry32(4)), mulberry32(4));
      for (let b = 0; b < 128; b++) {
        for (const n of band.bar(b).bass) {
          expect(n.midi).toBeGreaterThanOrEqual(28);
          if (tl.changeBefore(n.slot) === n.slot) expect(mod12(n.midi)).toBe(tl.chordAt(n.slot).root);
        }
      }
    }
  });
});
