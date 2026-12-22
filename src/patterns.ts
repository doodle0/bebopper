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
}

// ---------------------------------------------------------------- arpeggios
// Degree tokens: 1 3 5 7 9 11 13 b9; suffix "_" = octave below, "^" = octave above.
export interface ArpPattern extends PatternBase {
  degrees: string[];
}

export const ARPEGGIOS: ArpPattern[] = [
  { id: 'a1357', name: '1-3-5-7 up', degrees: ['1', '3', '5', '7'], weight: 1 },
  { id: 'a3579', name: '3-5-7-9 up', degrees: ['3', '5', '7', '9'], weight: 1.7 },
  { id: 'a7531', name: '7-5-3-1 down', degrees: ['7', '5', '3', '1'], weight: 1 },
  { id: 'a9753', name: '9-7-5-3 down', degrees: ['9', '7', '5', '3'], weight: 1.3 },
  { id: 'a5793', name: '5-7-9-3 up', degrees: ['5', '7', '9', '3^'], weight: 0.8 },
  { id: 'a7935', name: '7-9-3-5 up (rootless)', degrees: ['7_', '9_', '3', '5'], weight: 0.8 },
  { id: 'a5317', name: '5-3-1-7 down', degrees: ['5', '3', '1', '7_'], weight: 0.8 },
  { id: 'a1235', name: '1-2-3-5 digital', degrees: ['1', '9_', '3', '5'], weight: 0.9 },
  { id: 'a357b9', name: '3-5-7-♭9 up', degrees: ['3', '5', '7', 'b9'], weight: 1.5, only: ['dom', 'domb9'] },
  // Octave-displaced shapes: the line drops a sixth or more, then climbs back.
  { id: 'p3579', name: '3 (high), drop to 5-7-9', degrees: ['3^', '5', '7', '9'], weight: 1.1 },
  { id: 'p1357', name: '1 (high), drop to 3-5-7', degrees: ['1^', '3', '5', '7'], weight: 0.8 },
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
  { id: 'eDuCd', name: 'scale above, chromatic below', moves: ['D+', 'C-'], weight: 2.2 },
  { id: 'eCdDu', name: 'chromatic below, scale above', moves: ['C-', 'D+'], weight: 1.2 },
  { id: 'eCuCd', name: 'chromatic above & below', moves: ['C+', 'C-'], weight: 1 },
  { id: 'eDuDd', name: 'scale above & below', moves: ['D+', 'D-'], weight: 0.8 },
  { id: 'eDuCu', name: 'double chromatic from above', moves: ['D+', 'C+'], weight: 0.9 },
  { id: 'eDdCd', name: 'double chromatic from below', moves: ['D-', 'C-'], weight: 0.7 },
  { id: 'eDuDdCd', name: 'above, below, chromatic below', moves: ['D+', 'D-', 'C-'], weight: 1.6 },
  { id: 'eCdDuCu', name: 'chromatic below, above, chromatic above', moves: ['C-', 'D+', 'C+'], weight: 0.8 },
  { id: 'eD2DuCd', name: 'scale down, chromatic below', moves: ['D2+', 'D+', 'C-'], weight: 1 },
  { id: 'eDuCuDdCd', name: '4-note: above ×2, below ×2', moves: ['D+', 'C+', 'D-', 'C-'], weight: 0.7 },
];

/** Target weights by chord degree: guide tones (3rds and 7ths) first. */
export const TARGET_WEIGHTS: Record<string, number> = { '3': 3, '7': 2.6, '1': 1.1, '5': 0.9, '9': 0.5 };

// ------------------------------------------------------------- scale figures
// Steps along the bebop scale, one per eighth, starting on a beat tone.
export interface ScalePattern extends PatternBase {
  /** +1 / -1 steps (relative to the chosen direction when `relative`). */
  steps: number[];
  /** If true, the steps are multiplied by the line's current direction. */
  relative: boolean;
  /** Play the first three notes as a triplet on one beat. */
  triplet?: boolean;
}

export const SCALES: ScalePattern[] = [
  { id: 'sRun4', name: 'bebop scale run (2 beats)', steps: [1, 1, 1], relative: true, weight: 1.6 },
  { id: 'sRun8', name: 'bebop scale run (4 beats)', steps: [1, 1, 1, 1, 1, 1, 1], relative: true, weight: 1.3 },
  { id: 'sTurn', name: 'scale turn (1-2-3-2)', steps: [1, 1, -1], relative: true, weight: 0.8 },
  { id: 'sTrip', name: 'triplet ornament, then on', steps: [-1, 1, 1, 1], relative: true, triplet: true, weight: 2.4 },
  { id: 'sUpDown', name: 'turn, then run back', steps: [1, 1, -1, -1, -1, -1, -1], relative: true, weight: 0.7 },
];

export const ALL_PATTERNS: Record<Element, PatternBase[]> = {
  arp: ARPEGGIOS,
  enc: ENCLOSURES,
  scale: SCALES,
};
