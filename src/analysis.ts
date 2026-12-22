// Harmonic analysis: reads a chart as groups of chords that move together
// (ii-V-I, turnarounds, backdoor cadences, dominant cycles) and names the key
// each group belongs to. Everything the soloist plans is planned per group.

import { Chord, mod12, parseChord, pitchName } from './theory';
import { Timeline } from './tunes';

export type GroupKind = 'ii-V' | 'turnaround' | 'backdoor' | 'cycle' | 'V-I' | 'single';

/** What a chord does inside its group. */
export type Job =
  | 'I' | 'IV' | 'ii' | 'iii' | 'vi' | 'i' | 'iv' | 'dim'
  | 'V' // resolves (or wants to) down a fifth at the end of a group
  | 'link' // a dominant leading to the next chord of the same group
  | 'colour'; // a dominant that is a colour, not a V: IV7, II7, ♭VII7

export interface Change extends Chord {
  start: number;
  end: number;
  job: Job;
  numeral: string;
}

export interface Group {
  kind: GroupKind;
  /** Pitch class of the local key. */
  key: number;
  minor: boolean;
  label: string;
  changes: Change[];
  start: number;
  end: number;
  /** Slot of the chord the group resolves to; may be the top of the next chorus. */
  goal: number;
  /** True when this ii-V directly follows another, as a sequence. */
  chain: boolean;
}

const isMin = (c: Chord) => c.quality === 'min7' || c.quality === 'min6' || c.quality === 'halfdim';
const isDom = (c: Chord) => c.quality === 'dom' || c.quality === 'domb9';
const isTonic = (c: Chord) => c.quality === 'maj' || c.quality === 'min6';
const NUMERALS = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];

function numeral(c: Chord, key: number): string {
  const n = NUMERALS[mod12(c.root - key)];
  switch (c.quality) {
    case 'maj': return n;
    case 'dom': case 'domb9': return `${n}7`;
    case 'halfdim': return `${n.toLowerCase()}ø`;
    case 'dim': return `${n.toLowerCase()}°`;
    default: return n.toLowerCase();
  }
}

export function analyse(tl: Timeline): Group[] {
  const tonic = parseChord(tl.tune.key).root;
  const list: { c: Chord; start: number; end: number }[] = [];
  for (let s = 0; s < tl.length; ) {
    const end = Math.min(tl.length, tl.changeAfter(s));
    list.push({ c: tl.chordAt(s), start: s, end });
    s = end;
  }
  const n = list.length;
  const at = (i: number) => list[i % n].c;
  const deg = (i: number) => mod12(at(i).root - tonic);
  const fifth = (i: number) => mod12(at(i + 1).root - at(i).root) === 5; // i falls a fifth to i+1
  const groups: Group[] = [];

  const push = (kind: GroupKind, i: number, jobs: Job[], key: number, minor: boolean, name: string) => {
    const changes = jobs.map((job, k) => ({ ...list[i + k].c, start: list[i + k].start, end: list[i + k].end, job, numeral: numeral(list[i + k].c, key) }));
    const last = changes[changes.length - 1];
    const prev = groups[groups.length - 1];
    groups.push({
      kind, key, minor, changes, start: changes[0].start, end: last.end,
      label: key === tonic && !minor ? name : `${name} in ${pitchName(key)}${minor ? ' minor' : ''}`,
      goal: isTonic(last) && changes.length > 1 ? last.start : last.end,
      chain: kind === 'ii-V' && prev?.kind === 'ii-V',
    });
    return changes.length;
  };

  /** Is there a I/iii - VI7 - ii - V starting here? */
  const turnaround = (i: number) =>
    i + 3 < n && (deg(i) === 0 || deg(i) === 4) && !isDom(at(i)) &&
    isDom(at(i + 1)) && deg(i + 1) === 9 && isMin(at(i + 2)) && deg(i + 2) === 2 && isDom(at(i + 3)) && deg(i + 3) === 7;
  /** Does chord i resolve the cadence before it, and so belong to that group? */
  const closes = (i: number, key: number) => i < n && isTonic(at(i)) && at(i).root === key && !turnaround(i);

  for (let i = 0; i < n; ) {
    const c = at(i);
    if (turnaround(i)) {
      i += push('turnaround', i, [deg(i) === 0 ? 'I' : 'iii', 'link', 'ii', 'V'], tonic, false, 'turnaround');
      continue;
    }
    // iv-♭VII7 or IV7-♭VII7: slipping home through the back door.
    if (i + 1 < n && isDom(at(i + 1)) && deg(i + 1) === 10 && deg(i) === 5 && [0, 2, 4].includes(deg(i + 2)) && !isDom(at(i + 2))) {
      i += push('backdoor', i, [isDom(c) ? 'colour' : 'iv', 'colour'], tonic, false, 'backdoor');
      continue;
    }
    if (i + 1 < n && isMin(c) && c.quality !== 'min6' && isDom(at(i + 1)) && fifth(i)) {
      const key = mod12(at(i + 1).root + 5);
      const next = at(i + 2);
      const minor = c.quality === 'halfdim' || (next.root === key && next.quality === 'min6');
      const full = closes(i + 2, key);
      i += push('ii-V', i, full ? ['ii', 'V', minor ? 'i' : 'I'] : ['ii', 'V'], key, minor, full ? 'ii-V-I' : 'ii-V');
      continue;
    }
    if (isDom(c)) {
      let k = 1;
      while (i + k < n && isDom(at(i + k)) && fifth(i + k - 1)) k++;
      if (k >= 2) {
        const resolves = fifth(i + k - 1);
        const jobs: Job[] = Array.from({ length: k }, (_, j) => (j < k - 1 ? 'link' : resolves ? 'V' : 'colour'));
        i += push('cycle', i, jobs, tonic, false, 'cycle of fifths');
        continue;
      }
      const key = mod12(c.root + 5);
      if (closes(i + 1, key)) {
        const minor = at(i + 1).quality === 'min6';
        i += push('V-I', i, ['V', minor ? 'i' : 'I'], key, minor, minor ? 'V-i' : 'V-I');
        continue;
      }
      i += push('single', i, [fifth(i) ? 'V' : 'colour'], tonic, false, numeral(c, tonic));
      continue;
    }
    const job: Job = c.quality === 'dim' ? 'dim' : c.quality === 'min6' ? 'i' : c.quality === 'maj' ? (deg(i) === 5 ? 'IV' : 'I')
      : deg(i) === 4 ? 'iii' : deg(i) === 9 ? 'vi' : 'ii';
    i += push('single', i, [job], tonic, false, numeral(c, tonic));
  }
  return groups;
}
