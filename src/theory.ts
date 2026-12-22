// Pitch, chord and scale vocabulary for bebop lines.
//
// Every chord quality carries an 8-note *bebop scale* laid out so that the
// even indices are the chord's "beat tones". Walking the scale one step per
// eighth note from a beat tone on a downbeat keeps chord tones on the beat:
// that is the whole point of the bebop scale's added chromatic passing tone.

export type Quality = 'maj' | 'dom' | 'domb9' | 'min7' | 'min6' | 'halfdim' | 'dim';

export interface QualityDef {
  /** 8 semitone offsets from the root; even indices are beat tones. */
  bebop: number[];
  /** Index in `bebop` of the added passing tone, or -1 (symmetric diminished). */
  passing: number;
  /** Stacked thirds: 1, 3, 5, 7, 9, 11, 13 as semitones above the root. */
  stack: number[];
  scaleName: string;
}

export const QUALITIES: Record<Quality, QualityDef> = {
  // 1 2 3 4 5 #5 6 7  -> beat tones 1 3 5 6
  maj: { bebop: [0, 2, 4, 5, 7, 8, 9, 11], passing: 5, stack: [0, 4, 7, 11, 14, 18, 21], scaleName: 'major bebop' },
  // 1 2 3 4 5 6 b7 7  -> beat tones 1 3 5 b7
  dom: { bebop: [0, 2, 4, 5, 7, 9, 10, 11], passing: 7, stack: [0, 4, 7, 10, 14, 17, 21], scaleName: 'dominant bebop' },
  // 1 b2 3 4 5 b6 b7 7 (phrygian dominant + passing 7) -> beat tones 1 3 5 b7
  domb9: { bebop: [0, 1, 4, 5, 7, 8, 10, 11], passing: 7, stack: [0, 4, 7, 10, 13, 17, 20], scaleName: 'dominant ♭9 bebop' },
  // dorian + passing natural 7 -> beat tones 1 b3 5 b7
  min7: { bebop: [0, 2, 3, 5, 7, 9, 10, 11], passing: 7, stack: [0, 3, 7, 10, 14, 17, 21], scaleName: 'dorian bebop' },
  // melodic minor + passing #5 -> beat tones 1 b3 5 6
  min6: { bebop: [0, 2, 3, 5, 7, 8, 9, 11], passing: 5, stack: [0, 3, 7, 9, 14, 17, 21], scaleName: 'minor-6 bebop' },
  // locrian #2 + passing natural 7 -> beat tones 1 b3 b5 b7
  halfdim: { bebop: [0, 2, 3, 5, 6, 8, 10, 11], passing: 7, stack: [0, 3, 6, 10, 14, 17, 20], scaleName: 'locrian ♮2 bebop' },
  // whole-half diminished -> beat tones 1 b3 b5 bb7
  dim: { bebop: [0, 2, 3, 5, 6, 8, 9, 11], passing: -1, stack: [0, 3, 6, 9, 14, 17, 20], scaleName: 'diminished (W-H)' },
};

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function pitchName(midi: number, withOctave = false): string {
  const name = FLAT_NAMES[mod12(midi)];
  return withOctave ? `${name}${Math.floor(midi / 12) - 1}` : name;
}

export interface Chord {
  symbol: string;
  root: number; // pitch class
  quality: Quality;
}

/** Parse lead-sheet symbols: Bb6, G7, Cm7, Em7b5, Edim7, Abo, Abmaj7, C7#9, Fm6, Bb-7. */
export function parseChord(symbol: string): Chord {
  const m = /^([A-G])([b#♭♯]?)(.*)$/.exec(symbol.trim());
  if (!m) throw new Error(`Bad chord symbol: ${symbol}`);
  let root = LETTER_PC[m[1]];
  if (m[2] === 'b' || m[2] === '♭') root -= 1;
  if (m[2] === '#' || m[2] === '♯') root += 1;
  const q = m[3].replace(/\s+/g, '');
  let quality: Quality;
  if (/^(m7b5|-7b5|ø7?|min7b5)$/.test(q)) quality = 'halfdim';
  else if (/^(dim7?|o7?|°7?)$/.test(q)) quality = 'dim';
  else if (/^(m|-|min)(6|maj7|Δ)?$/.test(q)) quality = 'min6';
  else if (/^(m|-|min)(7|9|11)$/.test(q)) quality = 'min7';
  else if (/^7(b9|#9|♭9|♯9|alt|b13|#5)+$/.test(q)) quality = 'domb9';
  else if (/^(7|9|13|7sus)$/.test(q)) quality = 'dom';
  else if (/^(|6|69|6\/9|maj7|maj9|Δ7?|M7)$/.test(q)) quality = 'maj';
  else throw new Error(`Unknown chord quality in ${symbol}`);
  return { symbol, root: mod12(root), quality };
}

export const def = (c: Chord) => QUALITIES[c.quality];

/** Pitch classes of the 8-note bebop scale. */
export function bebopPcs(c: Chord): number[] {
  return def(c).bebop.map((o) => mod12(c.root + o));
}

/** Pitch classes on which a scale run should sit on the beat (even bebop indices). */
export function beatPcs(c: Chord): number[] {
  return def(c).bebop.filter((_, i) => i % 2 === 0).map((o) => mod12(c.root + o));
}

/** The 7-note parent scale (bebop scale minus its passing tone); used for diatonic neighbours. */
export function parentPcs(c: Chord): number[] {
  const d = def(c);
  return d.bebop.filter((_, i) => i !== d.passing).map((o) => mod12(c.root + o));
}

/** Pitch classes of the 7th chord (1 3 5 7). */
export function chordPcs(c: Chord): number[] {
  return def(c).stack.slice(0, 4).map((o) => mod12(c.root + o));
}

/** Nearest pitch to `ref` whose class is in `pcs`, strictly in direction `dir` (+1 / -1). */
export function stepInSet(ref: number, pcs: number[], dir: 1 | -1): number {
  for (let d = 1; d <= 12; d++) {
    const m = ref + dir * d;
    if (pcs.includes(mod12(m))) return m;
  }
  return ref + dir;
}

/** All pitches in [lo, hi] whose class is in `pcs`. */
export function pitchesInRange(pcs: number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) if (pcs.includes(mod12(m))) out.push(m);
  return out;
}
