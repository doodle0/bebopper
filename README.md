# Bebopper

Bebopper improvises bebop lines over a chord chart, with a rhythm section, for as long as you let it. It rests on one idea: **most of a bebop line can be described with three elements (arpeggios, enclosures and scales), and much of a line's character comes from how they are mixed.** You set that mix by dragging a dot inside a triangle, and hear the result within a beat or two.

This README is mostly about the theory. To just play with it:

```sh
pnpm install
pnpm dev
```

## The problem bebop solves

At 220 bpm, chords often last two beats: four eighth notes. A listener has no time to hear the harmony unless the line itself spells it out. The basic tool is placement. Notes on the beat sound like harmony and notes off the beat sound like motion, so **chord tones tend to go on the beat, and other notes lead into them.** Each of the three elements is a different way to do that.

## 1. Arpeggios: stating the chord

An arpeggio spells the harmony directly. Bebop players often start on the 3rd rather than the root, because the bass already has the root and the upper notes add colour:

| Shape | Over | Notes | What you hear |
| --- | --- | --- | --- |
| 3-5-7-9 | Cm7 | E♭ G B♭ D | E♭maj7 on top of C |
| 3-5-7-♭9 | G7 | B D F A♭ | B diminished 7, pulling hard towards C |
| 3 (high), drop to 5-7-9 | G7 | B ↓ D F A | the same chord, with one note moved up an octave |

The last row matters more than it looks. Dropping a sixth and climbing back lets a line keep going without running out of range, and makes its contour angular. Rising arpeggios are often played as a triplet that lands on the next beat.

## 2. Enclosures: aiming at a note

An enclosure delays a chord tone by playing its neighbours first, then landing on it **on the beat**. For the 3rd of Cm7 (E♭):

```
F   D   E♭
|   |   └ target, on the beat
|   └ a half step below
└ the scale step above
```

The neighbours can be outside the chord, or even the key, because the ear judges them by where they resolve. This is where much of bebop's chromaticism comes from.

Two choices make enclosures work here:

- **Targets are mostly guide tones.** The 3rd and 7th tell you whether a chord is major, minor or dominant, so they are chosen about three times as often as the root or 5th.
- **The target belongs to the chord it lands on.** An enclosure can start over G7 and resolve to the 3rd of Cm7, so the line leads into the new chord.

## 3. Bebop scales: running without losing the beat

A seven-note scale played in eighths does not line up with a 4/4 bar. Descend C mixolydian from the root and chord tones soon fall off the beat:

```
beat   1     2     3     4
       C B♭  A G   F E   D C      on the beat: C A F D
```

Add one passing tone, the major 7th, and the scale has eight notes. Now it lines up:

```
beat   1     2     3     4
       C B   B♭ A  G F   E D      on the beat: C B♭ G E = C7
```

Bebopper gives each chord type an eight-note scale built on this principle:

| Chord | Scale on C (added tone in bold) | Notes on the beat |
| --- | --- | --- |
| Major | C D E F G **G♯** A B | C E G A |
| Dominant 7 | C D E F G A B♭ **B** | C E G B♭ |
| Dominant 7♭9 | C D♭ E F G A♭ B♭ **B** | C E G B♭ |
| Minor 7 | C D E♭ F G A B♭ **B** | C E♭ G B♭ |
| Minor 6 | C D E♭ F G **A♭** A B | C E♭ G A |
| Half-diminished | C D E♭ F G♭ A♭ B♭ **B** | C E♭ G♭ B♭ |
| Diminished 7 | C D E♭ F G♭ A♭ A B (already eight) | C E♭ G♭ A |

Names and spellings vary between teachers. In particular, "dorian bebop" often means a scale with an added major 3rd; this one adds the major 7th so that the minor 7 chord stays on the beat.

When the chord changes during a run, the line carries on in the same direction and locks onto the nearest chord tone of the new chord.

## The triangle: mixing the elements

The three shares always add up to 100%, so every possible mix is a point in a triangle. This is a **ternary plot**: a corner is a single element, the middle is an even blend.

- Towards **arpeggio**, lines get vertical: wide, harmonic, leaping.
- Towards **enclosure**, they get chromatic: winding, tense, always about to resolve.
- Towards **scale**, they get linear: smooth and running.

The elements have different lengths, so picking them at random with these weights would give the wrong proportions. Instead the generator counts the last 64 notes and favours whichever element has fallen behind. The hollow dot in the triangle shows the mix you are actually hearing.

## From elements to phrases

Correct notes in an even stream sound like an exercise. The generator also handles:

- **Voice leading.** Each figure starts near the last note, except for occasional leaps against the direction of the line, which are then filled in.
- **Phrase edges.** About 70% of phrases start off the beat. Many end with the clipped two-note figure that is often said to have given be-bop its name.
- **Rhythm.** Triplets, held notes and rests break up the eighths.
- **Minor resolutions.** A dominant chord that resolves down a fifth to a minor chord gets a ♭9.

## Checking it against Parker

The [Weimar Jazz Database](https://jazzomat.hfm-weimar.de/dbformat/dbcontent.html) contains note-by-note transcriptions of jazz solos. We compared the generator, at its default mix, with the six Charlie Parker solos there at 200 bpm or faster:

| | Parker | Bebopper |
| --- | --- | --- |
| Chord tones on the beat | 63% | 86% |
| Triplet notes | 21% | 14% |
| Longer notes inside a phrase | 13% | 6% |
| Leaps of a fourth or more | 12% | 5% |
| Phrases starting off the beat | 66% | 70% |
| Median phrase length (notes) | 14.5 | 17 |

The first row is the most interesting. "Chord tones on the beat" is a strong tendency, not a law: Parker breaks it over a third of the time, with superimposed harmony, delayed resolutions and blues phrasing. Bebopper follows the textbook more closely than he did.

**What the model leaves out:** sixteenth-note runs, developing a motif across phrases, quoting, blues inflection, and interaction between soloist and band. Three elements describe much of the vocabulary, but not the storytelling.

## The tunes

- **Rhythm Changes** (B♭): fast two-beat chords, then a bridge of dominants lasting two bars each.
- **Confirmation** (F): chains of ii-V movement, with a bridge that travels to B♭ and D♭.
- **Donna Lee** (A♭): long dominant chords and a turn to F minor in the second half.

The charts were checked against transcriptions in the same database. Where we chose a common lead-sheet variant instead, [`src/tunes.ts`](src/tunes.ts) says so.

## Where the theory lives in the code

| File | Contents |
| --- | --- |
| [`src/theory.ts`](src/theory.ts) | Chords, the eight-note scales, on-beat tones |
| [`src/patterns.ts`](src/patterns.ts) | The vocabulary of all three elements, as editable data |
| [`src/generator.ts`](src/generator.ts) | Phrasing, voice leading and mix steering |
| [`src/tunes.ts`](src/tunes.ts) | Chord charts |
| [`src/band.ts`](src/band.ts) | Walking bass, piano and drums |
| [`src/audio.ts`](src/audio.ts) | Synthesized instruments and swing timing |

To add a lick, add a line to `patterns.ts`; it will be transposed, voice-led and shown in the pattern library automatically. `pnpm test` checks the musical rules above, and `pnpm build` makes a static site in `dist/`.
