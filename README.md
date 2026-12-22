# Bebopper

Bebopper improvises bebop lines over a chord chart, with a rhythm section, for as long as you let it. It rests on one idea: **most of a bebop line can be described with three elements (arpeggios, enclosures and scales), and much of a line's character comes from how they are mixed.** You set that mix by dragging a dot inside a triangle, and hear the result within a beat or two.

**[Play it in the browser](https://doodle0.github.io/bebopper/)**, or run it locally:

```sh
pnpm install
pnpm dev
```

The rest of this README is mostly about the theory.

## Using it

Pick a tune, press play (or the space bar) and drag the dot in the triangle. The presets under it are good starting points, and the arrow keys nudge the dot.

| Control | What it does |
| --- | --- |
| Tempo, Swing | Speed, and how uneven the eighth notes are |
| Phrasing | From long unbroken lines to short phrases with more rests |
| Harmony | How far outside the key the soloist goes on V chords |
| Band switches | Mute the soloist, piano, bass or drums, to play along or take the solo yourself |
| Reset settings | Back to the defaults for everything above and the mix; the tune stays |

Your settings are remembered between visits.

The piano roll names the figure being played and the harmonic idea behind it, and the pattern library below highlights both as they go by. **Export chorus as MIDI** saves the latest chorus you heard, with the band; if a new chorus has only just begun, you get the one before it.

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

- **Targets are mostly guide tones.** The 3rd and 7th tell you whether a chord is major, minor or dominant, so each is favoured over the root or 5th by about three to one, unless the line is already heading for a planned note (see below).
- **The target belongs to the chord it lands on.** An enclosure can start over G7 and resolve to the 3rd of Cm7, so the line leads into the new chord.

## 3. Bebop scales: falling without losing the beat

A seven-note scale played in eighths does not line up with a 4/4 bar. Descend C mixolydian from the root and chord tones soon fall off the beat:

```
beat   1     2     3     4
       C B♭  A G   F E   D C      on the beat: C A F D
```

Add one passing tone and it lines up:

```
beat   1     2     3     4
       C B   B♭ A  G F   E D      on the beat: C B♭ G E = C7
```

The rule behind it is general: **where two chord tones are a whole step apart, fill the gap with the note between.** Applied to a seven-note mode, that produces its bebop scale, so the code stores the modes and derives the passing tones.

Direction matters just as much. **Lines tend to climb by arpeggio and fall by scale.** Chromatic passing tones belong to the way down: three falling half steps in a row are among Parker's most common figures, and three rising ones are rare.

## Barry Harris: one more note, and what to do when you get there

The pianist Barry Harris spent decades teaching how bebop lines are built. The parts of his method used here are marked with his name in the pattern library, apart from the scales, which have their own section there.

**Eight-note scales.** Harris saw the extra note as more than a patch. Add one to a major scale and it splits into two chords: a sixth chord on the beats and a diminished chord between them.

```
C  D  E  F  G  A♭ A  B      major sixth diminished
C     E     G     A         C6, on the beat
   D     F     A♭    B      B diminished, off the beat
```

So a line running down this scale keeps alternating between home and tension. The same idea gives a family of scales:

| Scale | On C | On the beat | Used for |
| --- | --- | --- | --- |
| Major sixth diminished | C D E F G A♭ A B | C6 | I |
| Minor sixth diminished | C D E♭ F G A♭ A B | Cm6 | minor tonic |
| Seventh diminished | C D E F G A♭ B♭ B | C7 | V, slightly dark |
| Seventh ♭5 diminished | C D E F G♭ A♭ B♭ B | C7♭5 | V7♭5 |
| The tritone's minor | D♭ E♭ F♭ G♭ A♭ A B♭ C | D♭m6 | V, altered |
| Diminished | C D♭ E♭ E F♯ G A B♭ | C♯ diminished | V7♭9 |

The tritone's minor is the minor sixth diminished scale a half step above the dominant's root. Without its extra note, it is the altered scale. (The first two and this one come out of the fill-the-gap rule above; the other three are stored whole.) The diminished scale was, to Harris, not "half step, whole step" but a diminished chord plus the roots of the four dominant chords you get by lowering any one of its notes.

**Half-step rules.** Which notes to add depends on where a run starts. On C7:

| Start on | Add | Notes |
| --- | --- | --- |
| 1, 3, 5 or ♭7 | one half step | E D C **B** B♭ A G F |
| 3 | three half steps | E **E♭** D **D♭** C **B** B♭ A |
| 2 or 6 | none | D C B♭ A G F |

The extra note doesn't have to be a half step. On a C major chord he would also play C **D** B A G F E D, putting the 2nd where no half step fits. His **chromatic scale** applies that all the way down: mode notes on the beat, a half step between them where there is room, and the mode note above where there isn't. On C7 that starts C B B♭ C A A♭ G F♯.

**Important arpeggios.** Harris's arpeggio is a triad with its bottom note repeated on top. On a dominant, three matter most: on C7, C major, G minor and B♭ major. The augmented triad on the root, C E G♯ C, leans into the resolution.

**The 5-4-3-2 phrases.** Four short phrases named after the scale degree that sets them off. When a run reaches the 5th, "do five":

| Phrase | In C major | On C7 | In C minor |
| --- | --- | --- | --- |
| 5 | G B C F E | the same | G B C F E♭ |
| 4 | F D D♯ E | the same | F D F E♭ |
| 3 | E G B D | E G B♭ D | E♭ G B D |
| 2 | D B C C♯ D | D B♭ B C | left out |

They link together, because each one arrives where the next begins:

```
5        4        3        2
G  B  C  F  D  D♯ E  G  B  D  B C C♯  D
```

He also advised soloists to **put the ii chord away**: over Dm7-G7, think only G7. The two scales have the same notes, so these phrases and runs treat a whole ii-V as one G7.

You will hear one of these phrases, alone or linked, about once a chorus. All four in a row are much rarer, once in 20 or 30 choruses, because they need the line to be near the 5th and the harmony to stay on one scale for more than a bar and a half.

*Sources: [barryharrismethod.com](https://barryharrismethod.com/method), which indexes his filmed classes, for the scales, the rules and the 4, 3 and 2; [Chris Parks's lessons](https://barryharrismethod.com/chris-parks-learn/small-phrases) for the 5 and the minor versions. Written accounts of the 5 differ slightly. We left out the 2 in minor because we found no clear spelling.*

## Functional harmony: the same chord is not always the same chord

A chord symbol says which notes the chord has. It doesn't say what the chord is *doing*, and that decides everything around the chord tones. Cm7 in B♭ is a ii and takes dorian; Dm7 in B♭ is a iii and takes phrygian, because the key has E♭ and B♭, not E and B. So Bebopper analyses the chart before it plays a note. Chords are read in **groups that move together**, each with its own local key:

| Group | Example in the charts |
| --- | --- |
| ii-V-I, major or minor | Cm7 F7 B♭6 |
| Turnaround (I or iii, VI7, ii, V7) | Dm7 G7 Cm7 F7 in B♭ |
| Backdoor cadence: home by way of ♭VII7 | E♭7 A♭7 in B♭; D♭m7 G♭7 in A♭ |
| Chain of ii-Vs, each one a step lower | Em7♭5 A7, Dm7 G7, Cm7 F7 |
| Cycle of dominants | D7 G7 C7 F7 |

The brackets on the chord chart show this reading, with Roman numerals. Each chord's job then gives its mode:

| Job | Mode | Avoid resting on |
| --- | --- | --- |
| I | ionian | 4 |
| IV | lydian | |
| ii, and the iv of a backdoor cadence | dorian | |
| iii | phrygian | ♭9, ♭13 |
| vi | aeolian | ♭13 |
| Minor tonic | melodic minor | |
| Half-diminished ii | locrian | ♭9 |
| Diminished chord | diminished (whole step first) | |
| V going to minor | phrygian dominant, or one of the ideas below | 4 |
| V going to major | mixolydian, or one of the ideas below | 4 |
| IV7, II7, ♭VII7: dominants used for colour | lydian dominant | |

**Avoid notes** are not forbidden. They work in passing, and sound wrong when a line stops on them. So they may pass by, but the line won't hold one or end a phrase on one.

**Tension and release.** The V chord is where a line can go furthest out, because the resolution explains it afterwards. The Harmony slider sets how often the soloist leaves the key. It starts at 30%, found by ear like the mix: tension works best when most of the line is inside. The ideas are:

- **Borrowed tones**: ♭9 and ♭13 from the parallel minor, even when the chord resolves to major.
- **The altered scale**: ♭9, ♯9, ♭5 and ♭13 together.
- **Eight-note dominants**: the seventh diminished, seventh ♭5 diminished and diminished scales above.
- **Tritone substitution**: D♭7 for G7. They share the same 3rd and 7th (B and F), so the guide tones survive while everything else moves a half step from home.
- **ii-V as one sound**: playing G7 through the whole of Dm7-G7, which is Harris's advice again.

The soloist picks **one idea per group**, not per chord, so a whole ii-V is coloured as a single gesture. In a chain of ii-Vs, a figure is often repeated on the next one down, which makes a sequence.

The piano hears the same choices, so if the soloist plays a ♭9, the chord underneath has it too.

## Going somewhere: planning back from the resolution

A line sounds aimless when each figure is chosen only from the one before it. So the line is planned from the far end:

1. Find where the current group resolves.
2. Choose a landing note there and at every chord change on the way, so that the landings form a smooth, gently falling path.
3. Improvise a dozen versions of each figure and favour those that arrive on the landing notes.

Textbooks describe the path as **guide tones**: the 7th of each chord falling to the 3rd of the next. That is real, but less strict than it is usually taught. In Parker's fast solos the two notes are linked at only about 14% of chord changes that fall a fifth. He lands on the 5th about as often as the 3rd, and on the root not much less, so the landing notes here follow his habits, not the textbook's.

On the piano roll, planned landings are outlined.

## The triangle: mixing the elements

The three shares always add up to 100%, so every possible mix is a point in a triangle. This is a **ternary plot**: a corner is a single element, the middle is an even blend.

- Towards **arpeggio**, lines get vertical: wide, harmonic, leaping.
- Towards **enclosure**, they get chromatic: winding, tense, always about to resolve.
- Towards **scale**, they get linear: smooth and running.

The elements have different lengths, so picking them at random with these weights would give the wrong proportions. Instead the generator counts the last 64 notes and favours whichever element has fallen behind. The hollow dot in the triangle shows the mix you are actually hearing.

The default, 25% arpeggio, 20% enclosure and 55% scale, was found by ear. So was the 30:10:60 preset. Both sit well away from an even blend: bebop is mostly linear, with arpeggios to climb and enclosures for emphasis.

## From elements to phrases

Correct notes in an even stream sound like an exercise. The generator also handles:

- **Voice leading.** Each figure starts near the last note, except for occasional leaps against the direction of the line, which are then filled in.
- **Phrase edges.** About 70% of phrases start off the beat. Many end with the clipped two-note figure that is often said to have given be-bop its name.
- **Endings.** Phrases come to rest mostly on the 5th, root, 6th or 9th, as Parker's do. Ending on the 3rd or 7th is correct but sounds unfinished.
- **Accents.** Dynamics follow the shape of the line: the peaks are accented and the valleys ghosted.
- **Answering.** A phrase sometimes opens with the same figure as the one before it, and each solo has its own favourite figures.
- **Rhythm.** Triplets, held notes and rests break up the eighths.

## Checking it against Parker

The [Weimar Jazz Database](https://jazzomat.hfm-weimar.de/dbformat/dbcontent.html) contains note-by-note transcriptions of jazz solos. We compared the generator, at its default settings, with the six Charlie Parker solos there at 200 bpm or faster:

| | Parker | Bebopper |
| --- | --- | --- |
| Chord tones on the beat | 63% | 78% |
| Triplet notes | 21% | 14% |
| Longer notes inside a phrase | 13% | 5% |
| Leaps of a fourth or more | 12% | 10% |
| 7th falling to the next 3rd | 14% | 11% |
| Phrases starting off the beat | 66% | 68% |
| Median phrase length (notes) | 14.5 | 17 |
| Overlap in four-note figures | 0.51 | 0.39 |

The last row compares how often each four-note shape turns up, from 0 (nothing in common) to 1 (identical). Parker's 0.51 is one half of his phrases against the other, so that is the realistic ceiling. Adding Harris's vocabulary left this score about where it was: it widened what the soloist can say without making the line measurably more like Parker's.

The first row is the most interesting musically. "Chord tones on the beat" is a strong tendency, not a law: Parker breaks it over a third of the time, with superimposed harmony, delayed resolutions and blues phrasing. Bebopper follows the textbook more closely than he did.

**What the model leaves out:** sixteenth-note runs, developing a motif beyond echoing its opening, quoting, blues inflection, and any interaction between soloist and band beyond sharing the same harmony. Three elements describe much of the vocabulary, but not the storytelling.

## The tunes

- **Rhythm Changes** (B♭): fast two-beat chords, then a bridge of dominants lasting two bars each.
- **Confirmation** (F): chains of ii-V movement, with a bridge that travels to B♭ and D♭.
- **Donna Lee** (A♭): long dominant chords and a turn to F minor in the second half.

The charts were checked against transcriptions in the same database. Where we chose a common lead-sheet variant instead, [`src/tunes.ts`](src/tunes.ts) says so.

## Where the theory lives in the code

| File | Contents |
| --- | --- |
| [`src/theory.ts`](src/theory.ts) | Chords, modes, avoid notes, passing tones, eight-note scales |
| [`src/analysis.ts`](src/analysis.ts) | Grouping the chart into ii-Vs, turnarounds and so on |
| [`src/harmony.ts`](src/harmony.ts) | One idea per group: modes and substitutions; hearing a ii-V as its V |
| [`src/patterns.ts`](src/patterns.ts) | The vocabulary as editable data, including the 5-4-3-2 phrases |
| [`src/generator.ts`](src/generator.ts) | Planning, phrasing, voice leading and mix steering |
| [`src/tunes.ts`](src/tunes.ts) | Chord charts |
| [`src/band.ts`](src/band.ts) | Walking bass, piano and drums |
| [`src/audio.ts`](src/audio.ts) | Synthesized instruments and swing timing |
| [`src/midi.ts`](src/midi.ts) | MIDI export |
| [`src/ternary.ts`](src/ternary.ts), [`src/views.ts`](src/views.ts) | The triangle, chord chart and piano roll |

To add a lick, add a line to `patterns.ts`; it will be transposed, voice-led and shown in the pattern library automatically. `pnpm test` checks many of the rules above, including the spelling of Harris's phrases and scales, and `pnpm build` makes a static site in `dist/`. Every push to `master` is tested, built and deployed to GitHub Pages by [`.github/workflows/pages.yml`](.github/workflows/pages.yml).
