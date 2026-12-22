// How the soloist hears the changes. Each harmonic group gets ONE idea (stay
// inside, darken the V, alter it, substitute it, play V throughout), so a ii-V
// is coloured as a single gesture. The piano reads the same decisions.

import { Change, Group, analyse } from './analysis';
import type { Rng } from './generator';
import { Chord, Mode, MODES, mod12, pitchName } from './theory';
import type { ScaleKind } from './patterns';
import { Timeline } from './tunes';

export type Idea = 'inside' | '♭9 on the V' | 'dark V' | 'altered V' | 'tritone sub' | 'V throughout'
  | '7th diminished' | '7♭5 diminished' | 'diminished scale';

/** A chord as the soloist hears it, which may be a substitute for the written one. */
export interface Heard extends Chord {
  mode: Mode;
}

export interface Pass {
  group: Group;
  idea: Idea;
  /** Absolute slots for this time around the form. */
  start: number;
  end: number;
  goal: number;
}

const M = MODES;

export class Harmony {
  /** 0 = strictly inside the key, 1 = lots of altered and substituted dominants. */
  colour = 0.3;
  readonly groups: Group[];
  private passes = new Map<number, Pass>();

  constructor(private tl: Timeline, private rng: Rng) {
    this.groups = analyse(tl);
  }

  /** The group sounding at `slot`, with the idea chosen for it this time around. */
  pass(slot: number): Pass {
    const local = this.tl.local(Math.floor(slot));
    const base = Math.floor(slot) - local;
    const group = this.groups.find((g) => local >= g.start && local < g.end)!;
    const start = base + group.start;
    let p = this.passes.get(start);
    if (!p) {
      p = { group, idea: this.choose(group), start, end: base + group.end, goal: base + group.goal };
      this.passes.set(start, p);
    }
    return p;
  }

  change(slot: number): Change {
    const local = this.tl.local(Math.floor(slot));
    return this.pass(slot).group.changes.find((c) => local >= c.start && local < c.end)!;
  }

  at(slot: number): Heard {
    const { group, idea } = this.pass(slot);
    const c = this.change(slot);
    const hear = (mode: Mode, as: Chord = c): Heard => ({
      symbol: as === c ? c.symbol : `${as.symbol} over ${c.symbol}`, root: as.root, quality: as.quality, mode,
    });
    switch (c.job) {
      case 'I': return hear(M.ionian);
      case 'IV': return hear(M.lydian);
      case 'iii': return hear(M.phrygian);
      case 'vi': return hear(M.aeolian);
      case 'i': return hear(M.melodicMinor);
      case 'dim': return hear(M.diminished);
      case 'colour': return hear(M.lydianDominant);
      case 'iv': return hear(M.dorian);
      case 'ii': {
        const v = group.changes[group.changes.indexOf(c) + 1];
        if (idea === 'V throughout' && v) return hear(group.minor ? M.phrygianDominant : M.mixolydian, v);
        return hear(c.quality === 'halfdim' ? M.locrian : M.dorian);
      }
      case 'link': {
        const next = group.changes[group.changes.indexOf(c) + 1];
        const toMinor = next.job === 'ii';
        if (idea === 'altered V') return hear(M.altered);
        if (idea === 'diminished scale') return hear(M.dominantDim);
        // In a cycle, substituting every other dominant makes the roots fall by half steps.
        if (idea === 'tritone sub' && group.kind === 'cycle' && group.changes.indexOf(c) % 2 === 1) return hear(M.lydianDominant, sub(c));
        return hear(toMinor || c.quality === 'domb9' ? M.phrygianDominant : M.mixolydian);
      }
      case 'V':
        if (idea === 'tritone sub') return hear(M.lydianDominant, sub(c));
        if (idea === 'altered V') return hear(M.altered);
        if (idea === 'diminished scale') return hear(M.dominantDim);
        if (idea === '7th diminished') return hear(M.seventhDim);
        if (idea === '7♭5 diminished') return hear(M.sevenFlatFiveDim);
        if (idea === 'dark V' || group.minor || c.quality === 'domb9') return hear(M.phrygianDominant);
        return hear(idea === '♭9 on the V' ? M.mixolydianFlat9 : M.mixolydian);
    }
  }

  prune(slot: number) {
    for (const [k, p] of this.passes) if (p.end < slot) this.passes.delete(k);
  }

  private choose(g: Group): Idea {
    if (!g.changes.some((c) => c.job === 'V' || c.job === 'link')) return 'inside';
    const k = this.colour * 2; // the weights below are as they apply at colour 0.5
    const hasII = g.changes.some((c) => c.job === 'ii');
    const w: [Idea, number][] = [
      ['inside', Math.max(0.02, 0.45 * (2 - k))],
      ['V throughout', hasII ? 0.2 * k : 0],
      ['♭9 on the V', g.minor ? 0 : 0.15 * k],
      ['dark V', g.minor ? 0 : 0.12 * k],
      ['7th diminished', g.minor ? 0 : 0.1 * k],
      ['7♭5 diminished', g.minor ? 0 : 0.05 * k],
      ['diminished scale', 0.12 * k],
      ['altered V', 0.14 * k],
      ['tritone sub', 0.12 * k],
    ];
    if (k === 0) return 'inside';
    let r = this.rng() * w.reduce((a, [, x]) => a + x, 0);
    for (const [idea, x] of w) if ((r -= x) <= 0) return idea;
    return 'inside';
  }
}

/**
 * The scale a phrase is thought in. Harris "puts the ii chord away": over Dm7 or
 * Bm7♭5 the soloist plays G7, whose notes are the same.
 */
export function thinkIn(c: Heard): { root: number; kind: ScaleKind } | null {
  switch (c.mode) {
    case M.ionian: return { root: c.root, kind: 'major' };
    case M.melodicMinor: return { root: c.root, kind: 'minor' };
    case M.mixolydian: return { root: c.root, kind: 'dominant' };
    case M.dorian: return { root: mod12(c.root + 5), kind: 'dominant' };
    case M.locrian: return { root: mod12(c.root - 4), kind: 'dominant' };
    default: return null;
  }
}

/** The dominant a tritone away: same 3rd and 7th, everything else a half step from home. */
function sub(c: Chord): Chord {
  const root = mod12(c.root + 6);
  return { symbol: `${pitchName(root)}7`, root, quality: 'dom' };
}
