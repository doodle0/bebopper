// Chord chart with per-bar mini piano rolls, and a large roll of the current line.

import { Cell, Note } from './generator';
import type { Group } from './analysis';
import type { Harmony } from './harmony';
import { Element } from './patterns';
import { pitchName } from './theory';
import { SLOTS_PER_BAR, Timeline } from './tunes';

type Colors = Record<Element | 'ink' | 'faint' | 'line' | 'field' | 'play', string>;

export function readColors(el: HTMLElement): Colors {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    arp: v('--arp'), enc: v('--enc'), scale: v('--scale'),
    ink: v('--ink'), faint: v('--faint'), line: v('--line'), field: v('--field'), play: v('--play'),
  };
}

const pretty = (sym: string) => sym.replace(/b(?=\d|$)/g, '♭').replace(/^([A-G])b/, '$1♭').replace(/#/g, '♯').replace('maj7', 'Δ7').replace('dim7', '°7').replace('m7♭5', 'ø7');

function fitCanvas(c: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: c.clientWidth, h: c.clientHeight };
}

// ------------------------------------------------------------------ chart

export class Chart {
  readonly el: HTMLElement;
  private cells: HTMLElement[] = [];
  private canvases: HTMLCanvasElement[] = [];
  private heads: HTMLElement[] = [];
  private current = -1;
  private sig: string[] = [];

  constructor(private tl: Timeline, groups: Group[], private onSeek?: (bar: number) => void) {
    this.el = document.createElement('div');
    this.el.className = 'chart';
    let bar = 0;
    for (const sec of tl.tune.sections) {
      const row = document.createElement('div');
      row.className = 'row';
      const lab = document.createElement('div');
      lab.className = 'sec';
      lab.textContent = sec.label;
      row.append(lab);
      for (const b of sec.bars) {
        const cell = document.createElement('div');
        cell.className = 'bar';
        const syms = b.split(/\s+/).filter(Boolean);
        const ch = document.createElement('div');
        ch.className = 'chords';
        syms.forEach((s, i) => {
          const slot = (bar + i / syms.length) * SLOTS_PER_BAR;
          const span = document.createElement('span');
          span.textContent = pretty(s);
          const change = groups.flatMap((g) => g.changes).find((c) => c.start === slot);
          const rn = document.createElement('small');
          rn.textContent = change?.numeral ?? '';
          span.append(rn);
          ch.append(span);
        });
        // The bracket: which harmonic group this bar belongs to.
        const g = groups.find((x) => bar * SLOTS_PER_BAR >= x.start && bar * SLOTS_PER_BAR < x.end)!;
        const br = document.createElement('div');
        br.className = `group${g.kind === 'single' ? ' lone' : ''}`;
        if (g.start === bar * SLOTS_PER_BAR) br.classList.add('first');
        if (g.end <= (bar + 1) * SLOTS_PER_BAR) br.classList.add('last');
        br.textContent = g.start === bar * SLOTS_PER_BAR && g.kind !== 'single' ? g.label : '';
        const cv = document.createElement('canvas');
        const head = document.createElement('i');
        head.className = 'head';
        cell.append(br, ch, cv, head);
        const n = bar;
        cell.title = `Bar ${n + 1}: ${g.label}`;
        if (this.onSeek) cell.addEventListener('dblclick', () => this.onSeek!(n));
        row.append(cell);
        this.cells.push(cell);
        this.canvases.push(cv);
        this.heads.push(head);
        bar++;
      }
      this.el.append(row);
    }
  }

  /** Draw this chorus' notes into the bar cells and move the playhead. */
  update(notes: Note[], now: number | null, colors: Colors, low: number, high: number) {
    const L = this.tl.length;
    const chorus = now === null ? Math.floor((notes[notes.length - 1]?.slot ?? 0) / L) : Math.floor(Math.max(0, now) / L);
    const base = chorus * L;
    const byBar: Note[][] = this.cells.map(() => []);
    for (const n of notes) {
      const local = n.slot - base;
      if (local < 0 || local >= L) continue;
      byBar[Math.floor(local / SLOTS_PER_BAR)].push(n);
    }
    // Only show what has already been heard (plus the bar being played).
    const limit = now === null ? Infinity : now - base;
    byBar.forEach((ns, i) => {
      const visible = ns.filter((n) => n.slot - base <= limit);
      const sig = `${chorus}:${visible.length}:${this.canvases[i].clientWidth}`;
      if (sig === this.sig[i]) return;
      this.sig[i] = sig;
      const { ctx, w, h } = fitCanvas(this.canvases[i]);
      ctx.clearRect(0, 0, w, h);
      const x0 = i * SLOTS_PER_BAR + base;
      const sx = w / SLOTS_PER_BAR;
      const py = (m: number) => h - 3 - ((m - low) / (high - low)) * (h - 6);
      for (const n of visible) {
        ctx.fillStyle = colors[n.el];
        const x = (n.slot - x0) * sx;
        ctx.fillRect(x + 0.5, py(n.midi) - 1.5, Math.max(2, n.dur * sx - 1.5), 3);
      }
    });
    const bar = now === null || now < 0 ? -1 : Math.floor((now - base) / SLOTS_PER_BAR);
    if (bar !== this.current) {
      this.cells[this.current]?.classList.remove('on');
      this.cells[bar]?.classList.add('on');
      this.current = bar;
    }
    if (bar >= 0 && now !== null) {
      const f = ((now - base) % SLOTS_PER_BAR) / SLOTS_PER_BAR;
      this.heads[bar].style.left = `${f * 100}%`;
    }
  }
}

// ------------------------------------------------------------------- roll

export class Roll {
  readonly el: HTMLCanvasElement;
  bars = 4;

  constructor(private tl: Timeline) {
    this.el = document.createElement('canvas');
    this.el.className = 'roll';
  }

  draw(notes: Note[], cells: Cell[], harmony: Harmony, now: number | null, colors: Colors, low: number, high: number) {
    const { ctx, w, h } = fitCanvas(this.el);
    this.bars = w < 640 ? 2 : 4;
    const span = this.bars * SLOTS_PER_BAR;
    const cur = Math.max(0, now ?? 0);
    const start = Math.floor(cur / span) * span;
    const top = 50; // group row + chord row
    const lab = 26; // cell label row
    const pTop = top + lab + 6;
    const pBot = h - 8;
    const sx = w / span;
    const lo = low - 2, hi = high + 2;
    const py = (m: number) => pBot - ((m - lo) / (hi - lo)) * (pBot - pTop);
    const rowH = (pBot - pTop) / (hi - lo);
    ctx.clearRect(0, 0, w, h);

    // Pitch lanes: shade the black keys.
    for (let m = lo; m <= hi; m++) {
      if ([1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12)) {
        ctx.fillStyle = colors.line;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(0, py(m) - rowH / 2, w, rowH);
        ctx.globalAlpha = 1;
      }
    }
    // Beat and bar lines.
    for (let s = 0; s <= span; s += 2) {
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = s % SLOTS_PER_BAR === 0 ? 2 : 1;
      ctx.globalAlpha = s % SLOTS_PER_BAR === 0 ? 1 : 0.5;
      ctx.beginPath();
      ctx.moveTo(s * sx + 0.5, s % SLOTS_PER_BAR === 0 ? 0 : top);
      ctx.lineTo(s * sx + 0.5, h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Chord symbols.
    ctx.font = '700 20px "Big Shoulders Display", "Arial Narrow", sans-serif';
    ctx.textBaseline = 'middle';
    let s = start;
    while (s < start + span) {
      const seg = this.tl.chordAt(s);
      const end = Math.min(start + span, s - this.tl.local(s) + seg.end);
      ctx.fillStyle = colors.ink;
      ctx.fillText(pretty(seg.symbol), (s - start) * sx + 8, 36);
      s = end;
    }
    // Harmonic groups, and the idea the soloist has picked for each.
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    for (let g = start; g < start + span; ) {
      const p = harmony.pass(g);
      if (p.group.kind !== 'single' && (now === null || p.start <= now + SLOTS_PER_BAR)) {
        const x1 = Math.max(0, (p.start - start) * sx) + 4;
        const x2 = Math.min(w, (p.end - start) * sx) - 4;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x1, 0, x2 - x1, 22);
        ctx.clip();
        ctx.fillStyle = colors.line;
        ctx.fillRect(x1, 0, x2 - x1, 20);
        ctx.fillStyle = colors.ink;
        ctx.fillText(`${p.group.label}: ${p.idea}`, x1 + 6, 11);
        ctx.restore();
      }
      g = p.end;
    }
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.fillStyle = colors.faint;
    ctx.textAlign = 'right';
    if (w >= 420) ctx.fillText(`bars ${this.tl.local(start) / SLOTS_PER_BAR + 1}–${this.tl.local(start) / SLOTS_PER_BAR + this.bars}`, w - 6, 36);
    ctx.textAlign = 'left';

    const limit = now === null ? Infinity : now + 0.5;
    // Cell brackets and labels.
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    for (const c of cells) {
      if (c.end <= start || c.slot >= start + span || c.slot > limit) continue;
      const x1 = Math.max(0, (c.slot - start) * sx) + 2;
      const x2 = Math.min(w, (c.end - start) * sx) - 2;
      ctx.fillStyle = colors[c.el];
      ctx.fillRect(x1, top + lab - 5, x2 - x1, 3);
      const text = c.label;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1, top, x2 - x1, lab);
      ctx.clip();
      ctx.fillStyle = colors.ink;
      ctx.globalAlpha = 0.9;
      ctx.fillText(text, x1 + 1, top + lab / 2 - 3);
      ctx.restore();
    }

    // Notes.
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    for (const n of notes) {
      if (n.slot + n.dur <= start || n.slot >= start + span || n.slot > limit) continue;
      const x = (n.slot - start) * sx;
      const nw = Math.max(3, n.dur * sx - 2);
      const y = py(n.midi);
      const hgt = Math.max(8, Math.min(16, rowH * 1.6));
      ctx.fillStyle = colors[n.el];
      ctx.globalAlpha = 0.55 + n.vel * 0.45;
      roundRect(ctx, x + 1, y - hgt / 2, nw, hgt, 3);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (n.landing) {
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 2;
        roundRect(ctx, x + 1, y - hgt / 2 - 1, nw, hgt + 2, 4);
        ctx.stroke();
      }
      if (nw > 18) {
        ctx.fillStyle = colors.field;
        ctx.fillText(pitchName(n.midi), x + 4, y + 0.5);
      }
    }
    // Melodic contour.
    ctx.strokeStyle = colors.ink;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let first = true;
    let prevEnd = -1;
    for (const n of notes) {
      if (n.slot + n.dur <= start || n.slot >= start + span || n.slot > limit) continue;
      const x = (n.slot - start) * sx + 4;
      const y = py(n.midi);
      if (first || n.slot - prevEnd > 0.6) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      first = false;
      prevEnd = n.slot + n.dur;
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (now !== null && now >= 0) {
      const x = (now - start) * sx;
      ctx.fillStyle = colors.play;
      ctx.fillRect(x - 1, 0, 2, h);
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export { pretty };
