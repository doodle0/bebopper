// The bebop vocabulary, as data.
//
// Arpeggios are written in chord degrees (with octave marks), enclosures as
// neighbour moves around a target chord tone, and scale figures as step
// sequences along the chord's 8-note bebop scale.

import { Quality } from './theory';

export type Element = 'arp' | 'enc' | 'scale';

export const ELEMENTS: Element[] = ['arp', 'enc', 'scale'];

export const ELEMENT_LABEL: Record<Element, string> = {
  arp: 'Arpeggio',
  enc: 'Enclosure',
  scale: 'Scale',
};

export interface PatternBase {
  id: string;
  name: string;
  /** Relative frequency within its element. */
  weight: number;
  /** Restrict to these chord qualities, if set. */
  only?: Quality[];
  /** Taught by Barry Harris; listed under his name in the library. */
  harris?: true;
}

// ---------------------------------------------------------------- arpeggios
// Degree tokens: 1 3 5 7 9 11 13 b9; suffix "_" = octave below, "^" = octave above.
export interface ArpPattern extends PatternBase {
  degrees: string[];
}

export const ARPEGGIOS: ArpPattern[] = [
  { id: 'a1357', name: '1-3-5-7 up', degrees: ['1', '3', '5', '7'], weight: 1 },
  { id: 'a3579', name: '3-5-7-9 up', degrees: ['3', '5', '7', '9'], weight: 1.7 },
  { id: 'a7531', name: '7-5-3-1 down', degrees: ['7', '5', '3', '1'], weight: 0.6 },
  { id: 'a9753', name: '9-7-5-3 down', degrees: ['9', '7', '5', '3'], weight: 0.8 },
  { id: 'a5793', name: '5-7-9-3 up', degrees: ['5', '7', '9', '3^'], weight: 0.8 },
  { id: 'a7935', name: '7-9-3-5 up (rootless)', degrees: ['7_', '9_', '3', '5'], weight: 0.8 },
  { id: 'a5317', name: '5-3-1-7 down', degrees: ['5', '3', '1', '7_'], weight: 0.5 },
  { id: 'a5312', name: '5-3-1-2 down and turn', degrees: ['5', '3', '1', '9_'], weight: 0.9 },
  { id: 'a1235', name: '1-2-3-5 digital', degrees: ['1', '9_', '3', '5'], weight: 0.9 },
  { id: 'a357b9', name: '3-5-7-♭9 up', degrees: ['3', '5', '7', 'b9'], weight: 1.5, only: ['dom', 'domb9'] },
  // Octave-displaced shapes: the line drops a sixth or more, then climbs back.
  { id: 'p3579', name: '3 (high), drop to 5-7-9', degrees: ['3^', '5', '7', '9'], weight: 1.1 },
  { id: 'p1357', name: '1 (high), drop to 3-5-7', degrees: ['1^', '3', '5', '7'], weight: 0.8 },
  // Harris's arpeggio is a triad with its bottom note repeated on top. On a
  // dominant three matter most: from the root, the 5th and the ♭7. The
  // augmented one leans into the resolution.
  { id: 'h1351', name: 'triad on the root, 1-3-5-1', degrees: ['1', '3', '5', '1^'], weight: 0.9, only: ['dom'], harris: true },
  { id: 'h5795', name: 'triad on the 5th, 5-7-9-5', degrees: ['5', '7', '9', '5^'], weight: 1.1, only: ['dom'], harris: true },
  { id: 'h79117', name: 'triad on the ♭7, 7-9-11-7', degrees: ['7', '9', '11', '7^'], weight: 1.0, only: ['dom'], harris: true },
  { id: 'hAug', name: 'augmented, 1-3-♯5-1', degrees: ['1', '3', '#5', '1^'], weight: 0.6, only: ['dom'], harris: true },
  { id: 'a1353', name: '1-3-5-3 triad turn', degrees: ['1', '3', '5', '3'], weight: 0.5 },
];

const DEGREE_INDEX: Record<string, number> = { '1': 0, '3': 1, '5': 2, '7': 3, '9': 4, '11': 5, '13': 6 };

/** Semitones above the root for a degree token, given the quality's stacked thirds. */
export function degreeSemitones(token: string, stack: number[]): number {
  let t = token;
  let oct = 0;
  while (t.endsWith('_')) { oct -= 12; t = t.slice(0, -1); }
  while (t.endsWith('^')) { oct += 12; t = t.slice(0, -1); }
  if (t === 'b9') return 13 + oct;
  if (t === '#5') return 8 + oct;
  // Stacks swap an avoided 11th for the 9th; an arpeggio that asks for it means it.
  if (t === '11' && stack[5] === stack[4]) return 17 + oct;
  const i = DEGREE_INDEX[t];
  if (i === undefined) throw new Error(`Bad degree ${token}`);
  return stack[i] + oct;
}

// --------------------------------------------------------------- enclosures
// Moves relative to the target: D+ / D- = diatonic neighbour above / below
// (in the target chord's scale), D2+ = two scale steps above,
// C+ / C- = chromatic neighbour above / below.
export type EncMove = 'D+' | 'D-' | 'D2+' | 'C+' | 'C-';

export interface EncPattern extends PatternBase {
  moves: EncMove[];
}

export const ENCLOSURES: EncPattern[] = [
  { id: 'eDuCd', name: 'scale above, chromatic below', moves: ['D+', 'C-'], weight: 1.6 },
  { id: 'eCdDu', name: 'chromatic below, scale above', moves: ['C-', 'D+'], weight: 1.2 },
  { id: 'eCuCd', name: 'chromatic above & below', moves: ['C+', 'C-'], weight: 1 },
  { id: 'eDuDd', name: 'scale above & below', moves: ['D+', 'D-'], weight: 0.8 },
  { id: 'eDuCu', name: 'double chromatic from above', moves: ['D+', 'C+'], weight: 1.6 },
  { id: 'eDdCd', name: 'double chromatic from below', moves: ['D-', 'C-'], weight: 0.7 },
  { id: 'eDuDdCd', name: 'above, below, chromatic below', moves: ['D+', 'D-', 'C-'], weight: 1.6 },
  { id: 'eCdDuCu', name: 'chromatic below, above, chromatic above', moves: ['C-', 'D+', 'C+'], weight: 0.8 },
  { id: 'eD2DuCd', name: 'scale down, chromatic below', moves: ['D2+', 'D+', 'C-'], weight: 1 },
  { id: 'eDuCuDdCd', name: '4-note: above ×2, below ×2', moves: ['D+', 'C+', 'D-', 'C-'], weight: 0.7 },
];

/** Target weights by chord degree: guide tones (3rds and 7ths) first. */
export const TARGET_WEIGHTS: Record<string, number> = { '3': 3, '7': 2.6, '1': 1.1, '5': 0.9, '9': 0.5 };

// ------------------------------------------------------------- scale figures
// Bebop scales run DOWN: that is where the chromatic passing tones belong.
// Going up, a line uses the plain mode, briefly, or an arpeggio instead.
export interface ScalePattern extends PatternBase {
  /**
   * +1 = up the mode, -1 = down the bebop scale, 'c' = down a half step,
   * 't' = up to the next chord tone, 'leap' = up a sixth or so to a chord tone,
   * 'm' = down the plain mode, 'over' = down two mode steps, 'h' = down Harris's
   * chromatic scale (mode notes on the beat, one extra note between each pair).
   */
  steps: (1 | -1 | 'c' | 't' | 'leap' | 'm' | 'over' | 'h')[];
  /** Start on one of these, in semitones above that scale's root. */
  from?: number[];
  /** Restrict to these scales, as `thinkIn` names them. */
  over?: ScaleKind[];
  /** Play the first three notes as a triplet on one beat. */
  triplet?: boolean;
}

export const SCALES: ScalePattern[] = [
  { id: 'sRun4', name: 'bebop scale down (2 beats)', steps: [-1, -1, -1], weight: 1.3 },
  { id: 'sRun8', name: 'bebop scale down (4 beats)', steps: [-1, -1, -1, -1, -1, -1, -1], weight: 1.4 },
  { id: 'sChrom', name: 'chromatic descent', steps: ['c', 'c', 'c'], weight: 0.7 },
  { id: 'sTrip', name: 'triplet turn, then down', steps: [1, -1, -1, -1], triplet: true, weight: 0.9 },
  { id: 'sTripDown', name: 'triplet down the scale', steps: [-1, -1, -1, -1], triplet: true, weight: 1.1 },
  { id: 'sUpDown', name: 'up a third, then down', steps: [1, 1, -1, -1, -1, -1, -1], weight: 0.9 },
  { id: 'sHop', name: 'up a chord tone, step down', steps: ['t', -1, -1], weight: 1.1 },
  { id: 'sLeap', name: 'step down, leap up', steps: [-1, -1, 'leap'], weight: 0.8 },
  { id: 'sUp', name: 'up the mode (2 beats)', steps: [1, 1, 1], weight: 0.5 },
];

// Harris's half-step rules: which notes to add depends on where a run starts.
const HALF_STEPS: ScalePattern[] = [
  { id: 'hThree', name: 'dominant from the 3rd, three half steps', steps: ['c', 'c', 'c', 'c', 'c', 'c', -1], from: [4], over: ['dominant'], weight: 9, harris: true },
  { id: 'hNone', name: 'dominant from the 2nd or 6th, no half step', steps: ['m', 'm', 'm', 'm', 'm'], from: [2, 9], over: ['dominant'], weight: 4, harris: true },
  { id: 'hAbove', name: 'major from the root, 2nd as the extra note', steps: [1, 'over', 'm', 'm', 'm', 'm', 'm'], from: [0], over: ['major'], weight: 8, harris: true },
  { id: 'hChrom', name: 'chromatic scale, mode notes on the beat', steps: ['h', 'h', 'h', 'h', 'h', 'h', 'h'], over: ['major', 'dominant', 'minor'], weight: 3.5, harris: true },
];
SCALES.push(...HALF_STEPS);

// ------------------------------------------------------- the 5-4-3-2 phrases
// Four short phrases named after the scale degree that sets them off: when a
// line reaches the 5th, "do five". Notes are semitones above the root; a nested
// triple is a triplet on one beat.
//
//   5:  5 7 1 4 3        4:  4 2 ♯2 3        3:  3 5 7 9        2:  2 7 1 ♯1 2
//
// They chain because each one ends on, or passes through, the next one's
// starting degree: 5 7 1 (4) 2 ♯2 (3) 5 7 (2) 7 1 ♯1 2. The 5 and 3 start on the
// beat and the 4 and 2 on the "and", so alone those two get a lead-in note.
export type ScaleKind = 'major' | 'dominant' | 'minor';
export type PhraseNote = number | [number, number, number];

export interface PhrasePattern extends PatternBase {
  line: Partial<Record<ScaleKind, PhraseNote[]>>;
  /** From this index on, the phrase may be moved up an octave (Harris's "pivot"). */
  pivot?: number;
}

const FIVE = [7, -1, 0];
const FOUR = { major: [5, 2, 3], dominant: [5, 2, 3], minor: [5, 2, 5] };
const THREE = { major: [4, -5, -1], dominant: [4, -5, -2], minor: [3, -5, -1] };
const TWO: { major: PhraseNote[]; dominant: PhraseNote[] } = { major: [2, [-1, 0, 1], 2], dominant: [2, -2, -1, 0] };
const THIRD = { major: 4, dominant: 4, minor: 3 };

const each = (f: (k: ScaleKind) => PhraseNote[]) => ({ major: f('major'), dominant: f('dominant'), minor: f('minor') });

// The weights are high because a phrase only gets a chance when the line is already
// near its degree and the harmony lasts long enough; the longer, the rarer.
export const PHRASES: PhrasePattern[] = [
  { id: 'h5', name: 'the 5: 5-7-1-4-3', line: each((k) => [...FIVE, 5, THIRD[k]]), weight: 4.5, harris: true },
  { id: 'h4', name: 'the 4: 4-2-♯2-3', line: each((k) => [7, ...FOUR[k], THIRD[k]]), weight: 4.5, harris: true },
  { id: 'h2', name: 'the 2: 2-7-1-♯1-2, or 2-♭7-7-1', line: { major: [4, ...TWO.major], dominant: [4, ...TWO.dominant] }, weight: 3.5, harris: true },
  { id: 'h54', name: '5 into 4', line: each((k) => [...FIVE, ...FOUR[k], THIRD[k]]), weight: 4.5, harris: true },
  { id: 'h43', name: '4 into 3', line: each((k) => [7, ...FOUR[k], ...THREE[k], 2]), pivot: 5, weight: 5, harris: true },
  { id: 'h53', name: '5 into 3', line: each((k) => [...FIVE, 5, ...THREE[k], 2]), pivot: 5, weight: 4.5, harris: true },
  {
    id: 'h5432', name: '5-4-3-2, all four', pivot: 7, weight: 45, harris: true,
    line: {
      major: [...FIVE, ...FOUR.major, ...THREE.major, ...TWO.major],
      dominant: [...FIVE, ...FOUR.dominant, ...THREE.dominant, ...TWO.dominant],
    },
  },
];

export const ALL_PATTERNS: Record<Element, PatternBase[]> = {
  arp: ARPEGGIOS,
  enc: ENCLOSURES,
  scale: [...SCALES, ...PHRASES],
};
