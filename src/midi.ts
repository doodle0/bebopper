// Minimal Standard MIDI File (type 1) writer. Eighth-note slots are written
// straight (480 ticks per quarter); a DAW's swing setting brings back the feel.

import { BarParts } from './band';
import { Note } from './generator';

const TPQ = 480;
const SLOT = TPQ / 2;
const GM_DRUM: Record<string, number> = { ride: 51, hat: 44, snare: 38, kick: 36 };

interface Ev { tick: number; data: number[] }

function vlq(n: number): number[] {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

function track(events: Ev[], name: string): number[] {
  events.sort((a, b) => a.tick - b.tick || (a.data[0] & 0xf0) - (b.data[0] & 0xf0));
  const nameBytes = [...new TextEncoder().encode(name)];
  const body: number[] = [0, 0xff, 0x03, ...vlq(nameBytes.length), ...nameBytes];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(Math.max(0, e.tick - last)), ...e.data);
    last = Math.max(last, e.tick);
  }
  body.push(0, 0xff, 0x2f, 0);
  const len = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...body];
}

function noteEvents(ch: number, start: number, dur: number, midi: number, vel: number, from: number): Ev[] {
  const t = Math.round((start - from) * SLOT);
  const v = Math.max(1, Math.min(127, Math.round(vel * 127)));
  return [
    { tick: t, data: [0x90 | ch, midi, v] },
    { tick: t + Math.max(1, Math.round(dur * SLOT) - 10), data: [0x80 | ch, midi, 0] },
  ];
}

export function toMidi(lead: Note[], bars: Map<number, BarParts>, fromSlot: number, toSlot: number, bpm: number, title: string): Uint8Array {
  const inRange = (s: number) => s >= fromSlot && s < toSlot;
  const tempo = Math.round(60_000_000 / bpm);
  const meta: Ev[] = [
    { tick: 0, data: [0xff, 0x51, 0x03, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255] },
    { tick: 0, data: [0xff, 0x58, 0x04, 4, 2, 24, 8] },
  ];
  const leadEv = [{ tick: 0, data: [0xc0, 65] }, ...lead.filter((n) => inRange(n.slot)).flatMap((n) => noteEvents(0, n.slot, n.dur, n.midi, n.vel, fromSlot))];
  const bassEv: Ev[] = [{ tick: 0, data: [0xc1, 32] }];
  const pianoEv: Ev[] = [{ tick: 0, data: [0xc2, 0] }];
  const drumEv: Ev[] = [];
  for (const parts of bars.values()) {
    for (const b of parts.bass) if (inRange(b.slot)) bassEv.push(...noteEvents(1, b.slot, b.dur, b.midi, b.vel, fromSlot));
    for (const c of parts.comp) if (inRange(c.slot)) for (const m of c.midis) pianoEv.push(...noteEvents(2, c.slot, c.dur, m, c.vel, fromSlot));
    for (const d of parts.drums) if (inRange(d.slot)) drumEv.push(...noteEvents(9, d.slot, 0.5, GM_DRUM[d.voice], d.vel, fromSlot));
  }
  const tracks = [track(meta, title), track(leadEv, 'Lead'), track(bassEv, 'Bass'), track(pianoEv, 'Piano'), track(drumEv, 'Drums')];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (TPQ >> 8) & 255, TPQ & 255];
  return new Uint8Array([...header, ...tracks.flat()]);
}
