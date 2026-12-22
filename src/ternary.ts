// Ternary (triangle) input: one draggable point whose barycentric
// coordinates are the arpeggio / enclosure / scale mix.

import { Weights } from './generator';
import { ELEMENTS, ELEMENT_LABEL, Element } from './patterns';

const W = 320;
const H = 290;
const PAD = 26;
// Vertices: arpeggio top, enclosure bottom-left, scale bottom-right.
const V: Record<Element, [number, number]> = {
  arp: [W / 2, PAD],
  enc: [PAD, H - PAD],
  scale: [W - PAD, H - PAD],
};

const NS = 'http://www.w3.org/2000/svg';

function toXY(w: Weights): [number, number] {
  let x = 0, y = 0;
  for (const e of ELEMENTS) { x += w[e] * V[e][0]; y += w[e] * V[e][1]; }
  return [x, y];
}

function toWeights(x: number, y: number): Weights {
  const [x1, y1] = V.arp, [x2, y2] = V.enc, [x3, y3] = V.scale;
  const det = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
  let a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / det;
  let e = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / det;
  let s = 1 - a - e;
  // Clamp into the triangle and renormalise.
  a = Math.max(0, a); e = Math.max(0, e); s = Math.max(0, s);
  const t = a + e + s;
  return { arp: a / t, enc: e / t, scale: s / t };
}

export class Ternary {
  readonly el: SVGSVGElement;
  private handle: SVGGElement;
  private ghost: SVGCircleElement;
  value: Weights;

  constructor(initial: Weights, private onChange: (w: Weights) => void) {
    this.value = initial;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'ternary');
    svg.setAttribute('role', 'slider');
    svg.setAttribute('aria-label', 'Element mix: drag between arpeggio, enclosure and scale. Arrow keys nudge.');
    svg.tabIndex = 0;
    this.el = svg;

    const pts = (ps: [number, number][]) => ps.map((p) => p.join(',')).join(' ');
    const defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = ELEMENTS.map((e) => {
      const [x, y] = V[e];
      return `<radialGradient id="g-${e}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${W * 0.85}">
        <stop offset="0" stop-color="var(--${e})" stop-opacity=".95"/><stop offset="1" stop-color="var(--${e})" stop-opacity="0"/></radialGradient>`;
    }).join('') + `<clipPath id="tri-clip"><polygon points="${pts([V.arp, V.enc, V.scale])}"/></clipPath>`;
    svg.append(defs);

    const g = document.createElementNS(NS, 'g');
    g.setAttribute('clip-path', 'url(#tri-clip)');
    g.innerHTML = `<rect width="${W}" height="${H}" fill="var(--field)"/>` +
      ELEMENTS.map((e) => `<rect width="${W}" height="${H}" fill="url(#g-${e})" style="mix-blend-mode:screen" opacity=".8"/>`).join('');
    svg.append(g);

    // Grid at 10% steps, parallel to each side.
    let grid = '';
    for (let i = 1; i < 10; i++) {
      const t = i / 10;
      for (const [a, b, c] of [['arp', 'enc', 'scale'], ['enc', 'scale', 'arp'], ['scale', 'arp', 'enc']] as const) {
        const p = [V[a][0] * t + V[b][0] * (1 - t), V[a][1] * t + V[b][1] * (1 - t)];
        const q = [V[a][0] * t + V[c][0] * (1 - t), V[a][1] * t + V[c][1] * (1 - t)];
        grid += `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" class="${i === 5 ? 'grid mid' : 'grid'}"/>`;
      }
    }
    const frame = document.createElementNS(NS, 'g');
    frame.innerHTML = grid + `<polygon points="${pts([V.arp, V.enc, V.scale])}" class="tri"/>`;
    svg.append(frame);

    this.ghost = document.createElementNS(NS, 'circle');
    this.ghost.setAttribute('r', '5');
    this.ghost.setAttribute('class', 'ghost');
    svg.append(this.ghost);

    this.handle = document.createElementNS(NS, 'g');
    this.handle.setAttribute('class', 'handle');
    this.handle.innerHTML = `<circle r="15" class="halo"/><circle r="8" class="dot"/>`;
    svg.append(this.handle);

    const fromEvent = (ev: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const x = ((ev.clientX - r.left) / r.width) * W;
      const y = ((ev.clientY - r.top) / r.height) * H;
      this.set(toWeights(x, y));
    };
    // A finger on the dot drags it. Anywhere else a tap moves the dot there and a
    // swipe scrolls the page, which the triangle would otherwise block on a phone.
    const onDot = (p: { clientX: number; clientY: number }) => {
      const r = svg.getBoundingClientRect();
      const [x, y] = toXY(this.value);
      return Math.hypot(p.clientX - r.left - (x / W) * r.width, p.clientY - r.top - (y / H) * r.height) <= 40;
    };
    svg.addEventListener('touchstart', (ev) => { if (ev.touches.length === 1 && onDot(ev.touches[0])) ev.preventDefault(); }, { passive: false });
    let tap: { id: number; x: number; y: number } | null = null;
    svg.addEventListener('pointerdown', (ev) => {
      if (!ev.isPrimary) return;
      if (ev.pointerType === 'touch' && !onDot(ev)) {
        tap = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
        return;
      }
      svg.setPointerCapture(ev.pointerId);
      svg.classList.add('dragging');
      if (ev.pointerType !== 'touch') fromEvent(ev);
    });
    svg.addEventListener('pointermove', (ev) => { if (svg.classList.contains('dragging') && svg.hasPointerCapture(ev.pointerId)) fromEvent(ev); });
    svg.addEventListener('pointerup', (ev) => {
      if (tap?.id === ev.pointerId && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) < 10) fromEvent(ev);
      tap = null;
      svg.classList.remove('dragging');
    });
    svg.addEventListener('pointercancel', () => { tap = null; svg.classList.remove('dragging'); });
    svg.addEventListener('keydown', (ev) => {
      const step = ev.shiftKey ? 16 : 5;
      const [x, y] = toXY(this.value);
      const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const m = d[ev.key];
      if (!m) return;
      ev.preventDefault();
      this.set(toWeights(x + m[0], y + m[1]));
    });
    this.render();
  }

  set(w: Weights, notify = true) {
    this.value = w;
    this.render();
    if (notify) this.onChange(w);
  }

  /** Show where the line actually sits (realised mix) as a small ghost dot. */
  showRealised(w: Weights | null) {
    if (!w) { this.ghost.style.display = 'none'; return; }
    const [x, y] = toXY(w);
    this.ghost.style.display = '';
    this.ghost.setAttribute('cx', String(x));
    this.ghost.setAttribute('cy', String(y));
  }

  private render() {
    const [x, y] = toXY(this.value);
    this.handle.setAttribute('transform', `translate(${x} ${y})`);
    this.el.setAttribute('aria-valuetext', ELEMENTS.map((e) => `${ELEMENT_LABEL[e]} ${Math.round(this.value[e] * 100)}%`).join(', '));
  }
}
