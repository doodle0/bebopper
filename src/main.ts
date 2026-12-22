import './style.css';
import { COUNT_IN, Channel, Player } from './audio';
import { Band } from './band';
import { ImprovGenerator, Weights } from './generator';
import { toMidi } from './midi';
import { ALL_PATTERNS, ELEMENTS, ELEMENT_LABEL, Element, PatternBase } from './patterns';
import { EIGHT_NOTE } from './theory';
import { Ternary } from './ternary';
import { TUNES, Timeline } from './tunes';
import { Chart, Roll, pretty, readColors } from './views';

interface Settings {
  tune: string;
  weights: Weights;
  tempo: Record<string, number>;
  swing: number;
  space: number;
  colour: number;
  mute: Record<Channel, boolean>;
}

const KEY = 'bebopper.settings.v1';
const DEFAULTS: Settings = {
  tune: 'rhythm',
  weights: { arp: 0.25, enc: 0.2, scale: 0.55 },
  tempo: Object.fromEntries(TUNES.map((t) => [t.id, t.tempo])),
  swing: 0.6,
  space: 0.35,
  colour: 0.3,
  mute: { lead: false, piano: false, bass: false, drums: false },
};

type Hot = { snapshot(fn: () => unknown): void; ready(fn: (d: unknown) => void): void; data?: unknown };
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;

function load(extra?: unknown): Settings {
  let saved: Partial<Settings> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* storage unavailable */ }
  const s = { ...DEFAULTS, ...saved, ...(extra as Partial<Settings> ?? {}) };
  s.tempo = { ...DEFAULTS.tempo, ...s.tempo };
  s.mute = { ...DEFAULTS.mute, ...s.mute };
  if (!TUNES.some((t) => t.id === s.tune)) s.tune = DEFAULTS.tune;
  return s;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Write only real changes, so an idle readout costs no layout. */
const setText = (id: string, text: string) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };

const ELEMENT_BLURB: Record<Element, string> = {
  arp: 'Chord tones stacked in thirds, often from the 3rd up to the 9th.',
  enc: 'Neighbour notes above and below that surround a chord tone and land on it on the beat.',
  scale: 'Each chord’s mode, run downwards with passing tones that keep chord tones on the beat.',
};

const HARRIS_BLURB: Record<Element, string> = {
  arp: 'Triads with the bottom note repeated on top. On a dominant, those on the root, 5th and ♭7 matter most.',
  enc: '',
  scale: 'His half-step rules, then the 5-4-3-2 phrases: when the line reaches that degree, it can play that phrase. The 3 by itself is 3-5-7-9, under arpeggios.',
};

const DEGREE = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];

const patternList = (ps: PatternBase[]) =>
  `<ol>${ps.map((p) => `<li id="pat-${p.id}"><span>${p.name}</span><em id="use-${p.id}">0</em></li>`).join('')}</ol>`;

function start(hotData?: unknown) {
  const settings = load(hotData);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ } };
  hot?.snapshot(() => settings);

  let timeline: Timeline;
  let gen: ImprovGenerator;
  let band: Band;
  let player: Player;
  let chart: Chart;
  let roll: Roll;
  let colors = readColors(document.body);
  const ternary = new Ternary(settings.weights, (w) => {
    settings.weights = w;
    gen.weights = w;
    save();
    renderMix();
    if (!player.playing) schedulePreview();
  });
  $('tri').append(ternary.el);

  // ------------------------------------------------------------- tunes
  $('tunes').innerHTML = TUNES.map((t) => `<button type="button" id="tune-${t.id}" data-id="${t.id}"><b>${t.title}</b><small>${t.key} · ${t.composer}</small></button>`).join('');
  $('tunes').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const was = active;
    settings.tune = b.dataset.id!;
    save();
    setup();
    if (was) void play();
  });

  // ------------------------------------------------------------ sliders
  const tempo = $<HTMLInputElement>('tempo');
  const swing = $<HTMLInputElement>('swing');
  const space = $<HTMLInputElement>('space');
  const colour = $<HTMLInputElement>('colour');
  const showSliders = () => {
    $('tempo-v').textContent = tempo.value;
    $('swing-v').textContent = `${Math.round(+swing.value * 100)}%`;
    $('space-v').textContent = +space.value < 0.25 ? 'long lines' : +space.value > 0.65 ? 'lots of air' : 'balanced';
    $('colour-v').textContent = `${Math.round(+colour.value * 100)}%`;
  };
  const fillSliders = () => {
    tempo.value = String(player.bpm);
    swing.value = String(settings.swing);
    space.value = String(settings.space);
    colour.value = String(settings.colour);
    showSliders();
  };
  tempo.addEventListener('input', () => {
    settings.tempo[settings.tune] = +tempo.value;
    player.setTempo(+tempo.value);
    save();
    showSliders();
  });
  swing.addEventListener('input', () => { settings.swing = +swing.value; player.setSwing(+swing.value); save(); showSliders(); });
  space.addEventListener('input', () => {
    settings.space = +space.value;
    gen.opts.space = +space.value;
    save();
    showSliders();
    if (!player.playing) schedulePreview();
  });

  colour.addEventListener('input', () => {
    settings.colour = +colour.value;
    gen.opts.colour = +colour.value;
    save();
    showSliders();
    if (!active) schedulePreview();
  });

  // ------------------------------------------------------------- mixer
  const chans: Channel[] = ['lead', 'piano', 'bass', 'drums'];
  $('mixer').innerHTML = chans.map((c) => `<label><input type="checkbox" id="ch-${c}"> ${c[0].toUpperCase() + c.slice(1)}</label>`).join('');
  for (const c of chans) {
    const box = $<HTMLInputElement>(`ch-${c}`);
    box.checked = !settings.mute[c];
    box.addEventListener('change', () => { settings.mute[c] = !box.checked; player.setMute(c, !box.checked); save(); });
  }

  // ------------------------------------------------------------ presets
  const PRESETS: { id: string; name: string; w: Weights }[] = [
    { id: 'sweet', name: 'Sweet spot 25:20:55', w: { arp: 0.25, enc: 0.2, scale: 0.55 } },
    { id: 'lean', name: 'Lean 30:10:60', w: { arp: 0.3, enc: 0.1, scale: 0.6 } },
    { id: 'even', name: 'Even thirds', w: { arp: 1 / 3, enc: 1 / 3, scale: 1 / 3 } },
    { id: 'vertical', name: 'Vertical', w: { arp: 0.62, enc: 0.23, scale: 0.15 } },
    { id: 'linear', name: 'Linear', w: { arp: 0.15, enc: 0.2, scale: 0.65 } },
    { id: 'chromatic', name: 'Chromatic', w: { arp: 0.2, enc: 0.6, scale: 0.2 } },
  ];
  $('presets').innerHTML = PRESETS.map((p) => `<button type="button" id="pre-${p.id}" data-id="${p.id}">${p.name}</button>`).join('');
  $('presets').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    const p = PRESETS.find((x) => x.id === b?.dataset.id);
    if (p) ternary.set({ ...p.w });
  });

  // Back to the defaults, without changing the tune or stopping the music.
  $('reset').addEventListener('click', () => {
    Object.assign(settings, { ...DEFAULTS, tune: settings.tune, tempo: { ...DEFAULTS.tempo }, mute: { ...DEFAULTS.mute } });
    player.setTempo(settings.tempo[settings.tune]);
    player.setSwing(settings.swing);
    gen.opts.space = settings.space;
    gen.opts.colour = settings.colour;
    for (const c of chans) {
      player.setMute(c, settings.mute[c]);
      $<HTMLInputElement>(`ch-${c}`).checked = !settings.mute[c];
    }
    fillSliders();
    ternary.set({ ...DEFAULTS.weights }); // also saves, and redraws the preview
  });

  // ------------------------------------------------------------ mix readout
  $('mix').innerHTML = ELEMENTS.map((e) => `
    <div class="mixrow ${e}">
      <span class="name">${ELEMENT_LABEL[e]}</span>
      <span class="pct" id="pct-${e}"></span>
      <span class="meter"><i id="real-${e}"></i><b id="tgt-${e}"></b></span>
    </div>`).join('');
  function renderMix() {
    const w = ternary.value;
    // Only notes already played count; the line is generated slightly ahead.
    const now = active ? player.now() ?? -1 : Infinity;
    const last = gen.notes.filter((n) => n.slot <= now).slice(-64);
    const heard = last.length > 8;
    const real = Object.fromEntries(ELEMENTS.map((e) => [e, last.filter((n) => n.el === e).length / (last.length || 1)])) as Weights;
    for (const e of ELEMENTS) {
      $(`pct-${e}`).textContent = `${Math.round(w[e] * 100)}%`;
      $(`tgt-${e}`).style.left = `${w[e] * 100}%`;
      $(`real-${e}`).style.width = `${heard ? real[e] * 100 : 0}%`;
    }
    ternary.showRealised(heard ? real : null);
  }

  // ------------------------------------------------------------ library
  $('library').innerHTML = ELEMENTS.map((e) => `
    <section class="lib ${e}">
      <h3>${ELEMENT_LABEL[e]}s</h3>
      <div class="fold-body"><p>${ELEMENT_BLURB[e]}</p>
      ${patternList(ALL_PATTERNS[e].filter((p) => !p.harris))}
      ${ALL_PATTERNS[e].some((p) => p.harris) ? `<h4>From Barry Harris</h4><p>${HARRIS_BLURB[e]}</p>${patternList(ALL_PATTERNS[e].filter((p) => p.harris))}` : ''}</div>
    </section>`).join('');
  $('scales').innerHTML = EIGHT_NOTE.map((s) => `
    <li id="esc-${s.id}">
      <strong>${s.name}</strong>
      <span class="degs">${s.notes.map((n) => `<span class="${s.beat.includes(n) ? 'beat' : ''}">${DEGREE[n]}</span>`).join(' ')}</span>
      <span class="use">${s.use}</span>
    </li>`).join('');
  // On phones each part of the library folds away; the button is hidden elsewhere.
  document.querySelectorAll('.lib').forEach((lib, i) => {
    const body = lib.querySelector('.fold-body')!;
    body.id = `fold-${i}`;
    const h = lib.querySelector('h3')!;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fold';
    b.setAttribute('aria-controls', body.id);
    b.setAttribute('aria-label', `Show ${h.textContent!.toLowerCase()}`);
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => b.setAttribute('aria-expanded', String(lib.classList.toggle('open'))));
    h.append(b);
  });
  $('settings-t').addEventListener('click', () => $('settings-t').setAttribute('aria-expanded', String($('controls').classList.toggle('open'))));
  let activeScale = '';
  let activePat = '';
  function renderLibrary(now: number | null) {
    for (const e of ELEMENTS) for (const p of ALL_PATTERNS[e]) setText(`use-${p.id}`, String(gen.usage[p.id] ?? 0));
    const cell = now === null ? undefined : gen.cells.find((c) => c.slot <= now && c.end > now);
    const id = cell?.pattern ?? '';
    if (id !== activePat) {
      if (activePat) $(`pat-${activePat}`)?.classList.remove('on');
      if (id) $(`pat-${id}`)?.classList.add('on');
      activePat = id;
    }
    const mode = cell && now !== null ? gen.harmony.at(now).mode : null;
    const scale = EIGHT_NOTE.find((s) => s.mode === mode)?.id ?? '';
    if (scale !== activeScale) {
      if (activeScale) $(`esc-${activeScale}`).classList.remove('on');
      if (scale) $(`esc-${scale}`).classList.add('on');
      activeScale = scale;
    }
    setText('now', cell ? cell.label : player.playing ? (now !== null && now < 0 ? 'Count-in…' : '…') : 'Press play, then drag the dot to change the mix.');
    $('now').className = cell ? cell.el : '';
  }

  // -------------------------------------------------------------- setup
  let previewTimer = 0;
  function schedulePreview() {
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => {
      if (active) return;
      makeGenerator();
      gen.generateUntil(timeline.length);
    }, 120);
  }

  function makeGenerator() {
    gen = new ImprovGenerator(timeline, Math.random);
    gen.weights = settings.weights;
    gen.opts.space = settings.space;
    gen.opts.colour = settings.colour;
    if (player) player.gen = gen;
  }

  function setup() {
    player?.stop();
    const tune = TUNES.find((t) => t.id === settings.tune)!;
    timeline = new Timeline(tune);
    makeGenerator();
    gen.generateUntil(timeline.length);
    band = new Band(timeline, gen.harmony);
    player = new Player(timeline, gen, band);
    player.bpm = settings.tempo[tune.id] ?? tune.tempo;
    player.swing = settings.swing;
    for (const c of chans) player.setMute(c, settings.mute[c]);

    fillSliders();
    for (const t of TUNES) $(`tune-${t.id}`).classList.toggle('on', t.id === tune.id);
    $('title').textContent = tune.title;
    $('meta').textContent = `${tune.composer} · key of ${tune.key} · ${tune.sections.map((s) => s.label).join('')} · ${timeline.bars} bars`;

    chart = new Chart(timeline, gen.harmony.groups);
    $('chart').replaceChildren(chart.el);
    roll = new Roll(timeline);
    $('roll').replaceChildren(roll.el);
    setPlaying(false);
  }

  let active = false; // true from the click on, before the audio has started
  function setPlaying(on: boolean) {
    active = on;
    for (const id of ['play', 'dock-play']) {
      $(id).classList.toggle('on', on);
      $(id).setAttribute('aria-label', on ? 'Stop' : 'Play');
    }
    void keepAwake(on);
    $('play-t').textContent = on ? 'Stop' : 'Play';
  }

  // Phones dim and lock while you only listen, so hold the screen on during a solo.
  let wake: WakeLockSentinel | null = null;
  async function keepAwake(on: boolean) {
    try {
      if (!on) { const w = wake; wake = null; await w?.release(); return; }
      if (wake && !wake.released) return;
      const w = await navigator.wakeLock?.request('screen');
      if (w && !active) await w.release(); // stopped while we were asking
      else wake = w ?? null;
    } catch { /* unsupported, refused, or low battery */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) { player.topUp(); return; }
    void keepAwake(true); // the browser drops the lock whenever the page is hidden
    player.resume();
  });

  async function play() {
    if (active) {
      player.stop();
      setPlaying(false);
      schedulePreview();
      return;
    }
    // iPhones mute web audio with the silent switch unless the page says it is a player.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    window.clearTimeout(previewTimer);
    makeGenerator(); // fresh line from bar 1
    band = new Band(timeline, gen.harmony);
    player.band = band;
    setPlaying(true);
    try {
      await player.start();
    } catch {
      setPlaying(false);
      $('now').textContent = 'Audio could not start in this browser.';
    }
  }

  for (const id of ['play', 'dock-play']) $(id).addEventListener('click', () => void play());
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.code === 'Space' && !t.closest('button, input[type=checkbox]')) {
      e.preventDefault();
      void play();
    }
  });

  // --------------------------------------------------------------- MIDI
  const exportBtn = $<HTMLButtonElement>('export');
  if ((window as unknown as { claude?: unknown }).claude) exportBtn.hidden = true; // downloads of .mid are not allowed in hosted pages
  exportBtn.addEventListener('click', () => {
    const rec = player.recorded;
    if (!rec.lead.length) {
      $('now').textContent = 'Play a little first: the export holds what you heard.';
      return;
    }
    const last = rec.lead[rec.lead.length - 1].slot;
    const L = timeline.length;
    const from = Math.max(0, Math.floor(last / L) * L - (last % L < L / 2 ? L : 0));
    const bytes = toMidi(rec.lead, rec.bars, from, from + L, player.bpm, `bebopper - ${timeline.tune.title}`);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/midi' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bebopper-${timeline.tune.id}-chorus${Math.floor(from / L) + 1}.mid`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  // ---------------------------------------------------------- render loop
  setup();
  renderMix();
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', () => (colors = readColors(document.body)));
  new MutationObserver(() => (colors = readColors(document.body))).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // The phone player bar: this chord, the next one, and the figure being played.
  function renderDock(now: number | null) {
    const at = Math.max(0, Math.floor(now ?? 0));
    const cell = now === null ? undefined : gen.cells.find((c) => c.slot <= now && c.end > now);
    setText('dock-chord', pretty(timeline.chordAt(at).symbol));
    setText('dock-next', now === null ? '' : `then ${pretty(timeline.chordAt(timeline.changeAfter(at)).symbol)}`);
    setText('dock-now', now === null ? timeline.tune.title : now < 0 ? 'Count-in…' : cell?.label.split(' · ')[0] ?? '…');
    $('dock-now').className = cell?.el ?? '';
  }

  let frame = 0;
  // Drawing competes with the audio, so phones draw half as often and nobody
  // draws what is scrolled out of view.
  const onScreen = new Set<globalThis.Element>();
  const watcher = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? onScreen.add(e.target) : onScreen.delete(e.target))));
  watcher.observe($('chart'));
  watcher.observe($('roll'));
  const minGap = matchMedia('(pointer: coarse)').matches ? 30 : 0;
  let drawn = 0;
  const loop = (at: number) => {
    requestAnimationFrame(loop);
    if (at - drawn < minGap) return;
    drawn = at;
    const now = player.now();
    const { low, high } = gen.opts;
    if (onScreen.has($('chart'))) chart.update(gen.notes, now, colors, low, high);
    if (onScreen.has($('roll'))) roll.draw(gen.notes, gen.cells, gen.harmony, now, colors, low, high);
    if (frame++ % 6 === 0) {
      renderMix();
      renderLibrary(now);
      renderDock(now);
      const chorus = now === null ? 0 : Math.floor(Math.max(0, now) / timeline.length) + 1;
      setText('chorus', now === null ? '' : now < 0 ? `count-in ${Math.floor((now + COUNT_IN) / 2) + 1}` : `chorus ${chorus}`);
    }
  };
  requestAnimationFrame(loop);
}

if (hot) hot.ready((d) => start(d));
else start();
