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

// ------------------------------------------------------------------- modes
export interface Mode {
  name: string;
  /** The seven (or eight) scale notes, in semitones above the root. */
  scale: number[];
  /** Tones that sit well on the beat. */
  beat: number[];
  /** 1 3 5 7 9 11 13 as this mode colours them. Avoid notes are swapped for the octave. */
  stack: number[];
  /** Fine in passing, sour when held, accented or used to end a phrase. */
  avoid: number[];
}

const mode = (name: string, scale: number[], beat: number[], stack: number[], avoid: number[] = []): Mode => ({ name, scale, beat, stack, avoid });

export const MODES = {
  ionian: mode('ionian', [0, 2, 4, 5, 7, 9, 11], [0, 4, 7, 9], [0, 4, 7, 11, 14, 14, 21], [5]),
  lydian: mode('lydian', [0, 2, 4, 6, 7, 9, 11], [0, 4, 7, 9], [0, 4, 7, 11, 14, 18, 21]),
  dorian: mode('dorian', [0, 2, 3, 5, 7, 9, 10], [0, 3, 7, 10], [0, 3, 7, 10, 14, 17, 21]),
  phrygian: mode('phrygian', [0, 1, 3, 5, 7, 8, 10], [0, 3, 7, 10], [0, 3, 7, 10, 12, 17, 19], [1, 8]),
  aeolian: mode('aeolian', [0, 2, 3, 5, 7, 8, 10], [0, 3, 7, 10], [0, 3, 7, 10, 14, 17, 19], [8]),
  locrian: mode('locrian', [0, 1, 3, 5, 6, 8, 10], [0, 3, 6, 10], [0, 3, 6, 10, 12, 17, 20], [1]),
  melodicMinor: mode('melodic minor', [0, 2, 3, 5, 7, 9, 11], [0, 3, 7, 9], [0, 3, 7, 11, 14, 17, 21]),
  mixolydian: mode('mixolydian', [0, 2, 4, 5, 7, 9, 10], [0, 4, 7, 10], [0, 4, 7, 10, 14, 14, 21], [5]),
  mixolydianFlat9: mode('mixolydian ♭9', [0, 1, 4, 5, 7, 9, 10], [0, 4, 7, 10], [0, 4, 7, 10, 13, 13, 21], [5]),
  phrygianDominant: mode('phrygian dominant', [0, 1, 4, 5, 7, 8, 10], [0, 4, 7, 10], [0, 4, 7, 10, 13, 13, 20], [5]),
  lydianDominant: mode('lydian dominant', [0, 2, 4, 6, 7, 9, 10], [0, 4, 7, 10], [0, 4, 7, 10, 14, 18, 21]),
  altered: mode('altered', [0, 1, 3, 4, 6, 8, 10], [1, 4, 8, 10], [0, 4, 8, 10, 13, 18, 20]),
  // Barry Harris's eight-note dominants: a chord on the beats, a diminished chord between.
  // The natural 7 is only ever a passing tone.
  seventhDim: mode('seventh diminished', [0, 2, 4, 5, 7, 8, 10, 11], [0, 4, 7, 10], [0, 4, 7, 10, 14, 14, 20], [5, 11]),
  sevenFlatFiveDim: mode('7♭5 diminished', [0, 2, 4, 5, 6, 8, 10, 11], [0, 4, 6, 10], [0, 4, 6, 10, 14, 14, 20], [5, 11]),
  // The diminished chord (3 5 ♭7 ♭9) plus the roots of the four dominants that share it.
  dominantDim: mode('diminished scale', [0, 1, 3, 4, 6, 7, 9, 10], [1, 4, 7, 10], [0, 4, 7, 10, 13, 18, 21]),
  diminished: mode('diminished', [0, 2, 3, 5, 6, 8, 9, 11], [0, 3, 6, 9], [0, 3, 6, 9, 14, 17, 20]),
} satisfies Record<string, Mode>;

/**
 * The eight-note scales the line runs down, listed for the library. The line
 * itself comes from `stepDown`, which fills in a seven-note mode or follows an
 * eight-note one as it is; the tests check that the two agree.
 */
export interface EightNote {
  id: string;
  name: string;
  mode: Mode;
  /** Where the scale's own root lies above the chord's. */
  offset: number;
  /** The scale in semitones above its own root, and which of those fall on the beat. */
  notes: number[];
  beat: number[];
  use: string;
}

export const EIGHT_NOTE: EightNote[] = [
  { id: 'maj6', name: 'Major sixth diminished', mode: MODES.ionian, offset: 0, notes: [0, 2, 4, 5, 7, 8, 9, 11], beat: [0, 4, 7, 9], use: 'I chords' },
  { id: 'min6', name: 'Minor sixth diminished', mode: MODES.melodicMinor, offset: 0, notes: [0, 2, 3, 5, 7, 8, 9, 11], beat: [0, 3, 7, 9], use: 'minor tonics' },
  { id: 'dom1', name: 'Dominant, one half step', mode: MODES.mixolydian, offset: 0, notes: [0, 2, 4, 5, 7, 9, 10, 11], beat: [0, 4, 7, 10], use: 'V7, inside' },
  { id: 'dom7', name: 'Seventh diminished', mode: MODES.seventhDim, offset: 0, notes: [0, 2, 4, 5, 7, 8, 10, 11], beat: [0, 4, 7, 10], use: 'V7, slightly dark' },
  { id: 'dom7b5', name: 'Seventh ♭5 diminished', mode: MODES.sevenFlatFiveDim, offset: 0, notes: [0, 2, 4, 5, 6, 8, 10, 11], beat: [0, 4, 6, 10], use: 'V7♭5' },
  { id: 'tritmin', name: 'The tritone’s minor', mode: MODES.altered, offset: 1, notes: [0, 2, 3, 5, 7, 8, 9, 11], beat: [0, 3, 7, 9], use: 'V7 altered: minor sixth diminished from a half step above the root' },
  { id: 'domdim', name: 'Diminished', mode: MODES.dominantDim, offset: 0, notes: [0, 1, 3, 4, 6, 7, 9, 10], beat: [1, 4, 7, 10], use: 'V7♭9: a diminished chord plus four dominant roots' },
];

type Modal = Chord & { mode: Mode };
const pcs = (c: Chord, ivs: number[]) => ivs.map((o) => mod12(c.root + o));

export const scalePcs = (c: Modal) => pcs(c, c.mode.scale);
export const beatPcs = (c: Modal) => pcs(c, c.mode.beat);
/** 1 3 5 7 as coloured by the mode. */
export const chordPcs = (c: Modal) => pcs(c, c.mode.stack.slice(0, 4));
export const isAvoid = (midi: number, c: Modal) => c.mode.avoid.includes(mod12(midi - c.root));

/**
 * One note further down a bebop line. Chord tones a whole step apart get the
 * chromatic note between them, which is exactly what turns a mixolydian scale
 * into the dominant bebop scale; elsewhere the line follows the mode.
 */
export function stepDown(from: number, c: Modal, landsOnBeat: boolean): number {
  const step = stepInSet(from, scalePcs(c), -1);
  const tone = stepInSet(from, beatPcs(c), -1);
  if (landsOnBeat) return from - tone <= 3 ? tone : step;
  return from - tone === 2 ? from - 1 : step;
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
