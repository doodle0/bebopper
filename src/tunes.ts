// Chord charts. One bar holds one chord or two (two beats each).
//
// Checked against the Weimar Jazz Database (jazzomat.hfm-weimar.de):
// - Donna Lee: Parker 1947, except bar 8 (Ebm7 Ab7 here, Ebm7 D7 there) and
//   bar 10 (Dbm7 Gb7 here, Dbm7 there).
// - Confirmation: Brecker 1981, with bars 5-6 as Bb7 | Am7 D7 rather than
//   Fm7 Bb7 | Am7b5 D7, and Gm7 C7 for C7 in bar 8.
// - Rhythm Changes: a composite of the Anthropology / Thriving on a Riff solos.

import { Chord, Quality, parseChord } from './theory';

export interface Section {
  label: string;
  bars: string[];
}

export interface Tune {
  id: string;
  title: string;
  composer: string;
  key: string;
  tempo: number;
  sections: Section[];
}

const bars = (s: string) => s.split('|').map((b) => b.trim());

const RHYTHM_A1 = bars('Bb6 G7 | Cm7 F7 | Dm7 G7 | Cm7 F7 | Fm7 Bb7 | Eb7 Ab7 | Dm7 G7 | Cm7 F7');
const RHYTHM_A2 = bars('Bb6 G7 | Cm7 F7 | Dm7 G7 | Cm7 F7 | Fm7 Bb7 | Eb7 Ab7 | Cm7 F7 | Bb6');
const CONF_A1 = bars('Fmaj7 | Em7b5 A7 | Dm7 G7 | Cm7 F7 | Bb7 | Am7 D7 | G7 | Gm7 C7');
const CONF_A2 = bars('Fmaj7 | Em7b5 A7 | Dm7 G7 | Cm7 F7 | Bb7 | Am7 D7 | Gm7 C7 | Fmaj7');

export const TUNES: Tune[] = [
  {
    id: 'rhythm',
    title: 'Rhythm Changes',
    composer: 'after Gershwin, “I Got Rhythm”',
    key: 'B♭',
    tempo: 220,
    sections: [
      { label: 'A', bars: RHYTHM_A1 },
      { label: 'A', bars: RHYTHM_A2 },
      { label: 'B', bars: bars('D7 | D7 | G7 | G7 | C7 | C7 | F7 | F7') },
      { label: 'A', bars: RHYTHM_A2 },
    ],
  },
  {
    id: 'confirmation',
    title: 'Confirmation',
    composer: 'Charlie Parker',
    key: 'F',
    tempo: 200,
    sections: [
      { label: 'A', bars: CONF_A1 },
      { label: 'A', bars: CONF_A2 },
      { label: 'B', bars: bars('Cm7 | F7 | Bbmaj7 | Bbmaj7 | Ebm7 | Ab7 | Dbmaj7 | Gm7 C7') },
      { label: 'A', bars: CONF_A2 },
    ],
  },
  {
    id: 'donnalee',
    title: 'Donna Lee',
    composer: 'Charlie Parker / Miles Davis',
    key: 'A♭',
    tempo: 230,
    sections: [
      { label: 'A', bars: bars('Abmaj7 | F7 | Bb7 | Bb7 | Bbm7 | Eb7 | Abmaj7 | Ebm7 Ab7') },
      { label: 'B', bars: bars('Dbmaj7 | Dbm7 Gb7 | Abmaj7 | F7 | Bb7 | Bb7 | Bbm7 | Eb7') },
      { label: 'A', bars: bars('Abmaj7 | F7 | Bb7 | Bb7 | C7 | C7 | Fm6 | C7#9') },
      { label: 'C', bars: bars('Fm6 | C7 | Fm6 | Abdim7 | Abmaj7 F7 | Bbm7 Eb7 | Abmaj7 | Bbm7 Eb7') },
    ],
  },
];

export const SLOTS_PER_BAR = 8; // eighth notes in 4/4

export interface Segment extends Chord {
  /** First slot (eighth note) of the chord within the form. */
  start: number;
  /** Slot after the chord's last one (exclusive), within the form. */
  end: number;
  bar: number;
}

const MINOR_LIKE: Quality[] = ['min7', 'min6', 'halfdim'];

/** A tune laid out on an eighth-note grid, cycling forever (chorus after chorus). */
export class Timeline {
  readonly segments: Segment[] = [];
  readonly length: number; // slots per chorus
  readonly bars: number;
  private bySlot: Segment[] = [];

  constructor(readonly tune: Tune) {
    let slot = 0;
    let bar = 0;
    for (const sec of tune.sections) {
      for (const b of sec.bars) {
        const syms = b.split(/\s+/).filter(Boolean);
        const each = SLOTS_PER_BAR / syms.length;
        for (const s of syms) {
          this.segments.push({ ...parseChord(s), start: slot, end: slot + each, bar });
          slot += each;
        }
        bar++;
      }
    }
    this.length = slot;
    this.bars = bar;
    // A dominant resolving down a fifth to a minor-type chord takes a b9.
    const n = this.segments.length;
    for (let i = 0; i < n; i++) {
      const s = this.segments[i];
      if (s.quality !== 'dom') continue;
      let j = (i + 1) % n;
      while (sameChord(this.segments[j], s) && j !== i) j = (j + 1) % n;
      const next = this.segments[j];
      if (MINOR_LIKE.includes(next.quality) && (next.root - s.root + 12) % 12 === 5) s.quality = 'domb9';
    }
    for (const s of this.segments) for (let k = s.start; k < s.end; k++) this.bySlot[k] = s;
  }

  local(slot: number): number {
    return ((slot % this.length) + this.length) % this.length;
  }

  chordAt(slot: number): Segment {
    return this.bySlot[this.local(Math.floor(slot))];
  }

  /** Absolute slot where the chord sounding at `slot` gives way to a different chord. */
  changeAfter(slot: number): number {
    const s = Math.floor(slot);
    const seg = this.chordAt(s);
    let end = s - this.local(s) + seg.end;
    while (sameChord(this.chordAt(end), seg) && end - s < this.length) end = end - this.local(end) + this.chordAt(end).end;
    return end;
  }

  /** Absolute slot at which the chord sounding at `slot` started (merging repeats). */
  changeBefore(slot: number): number {
    const s = Math.floor(slot);
    const seg = this.chordAt(s);
    let start = s - this.local(s) + seg.start;
    while (sameChord(this.chordAt(start - 1), seg) && s - start < this.length) start = start - 1 - this.local(start - 1) + this.chordAt(start - 1).start;
    return start;
  }
}

export const sameChord = (a: Chord, b: Chord) => a.root === b.root && a.quality === b.quality;
