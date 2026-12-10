// Circuit-hero client: fetches the three factories' live state snapshots,
// routes lanes as circuit traces from the cube, and renders real tickets
// in the detail modal (lane view → ticket drawer view).
import { factories, laneOrder, backlogColumns, badgeLabels, terminals, mixColor, type Terminal } from '../data/protoBoard';
import {
  tokenTotals, laneActive, queueWait, sumTokensMap, searchCount,
  filterFactories, mergedArchiveFromSearch, qualifyAll,
  histSpans, phaseAggregate, laneDwell, tokensFor, rowTotalTokens, reworkLoopsOf,
  mergesPerDay, mergeDayStats, medianMs, isMachinePipelineCard, computeRepoOverview,
  stuckCards, errorCards, deliveredToday, flowAverages, workflowRuns, runsInWindow,
  teammateLegTimings, type WorkflowRun, type LegGroupAg, type RepoOverviewStats,
  type StatCard, type TokenRow, type TokenTotals, type ArchiveRow, type MergedArchive,
  parseModelPricing, ratesFor, rowCostUsd, type PricingTable,
} from './boardStats';
import * as planFit from './planFit.js';
import type { PlanFitComboPart, PlanFitConfig, PlanFitPool, PlanFitTierVerdict } from './planFit.js';

type Card = StatCard & {
  author?: string; assignee?: string; labels?: string[];
  url?: string; branch?: string;
  bucket?: string;
  mergedAt?: string;
  head?: string;
};
type Snapshot = {
  factory: string; repo: string; tick: { at: string };
  lanes: Record<string, Card[]>; backlog?: Record<string, Card[]>;
};

const ALL_LANES = [...laneOrder, ...backlogColumns];
const TITLES: Record<string, string> = Object.fromEntries(ALL_LANES.map((l) => [l.id, l.title]));

const board = document.getElementById('board') as HTMLElement;
const svg = document.getElementById('wires') as unknown as SVGSVGElement;
const cube = document.getElementById('cube') as HTMLElement;
const modal = document.getElementById('phase-modal') as HTMLElement;
const statusEl = document.getElementById('tick-status') as HTMLElement;
const loadLine = document.getElementById('load-status') as HTMLElement;
const tabsBox = document.getElementById('factory-select') as HTMLElement;
const selectBtn = document.getElementById('factory-btn') as HTMLButtonElement;
const selectBtnName = document.getElementById('factory-btn-name') as HTMLElement;
const selectBtnDot = document.getElementById('factory-btn-dot') as HTMLElement;
const selectMenu = document.getElementById('factory-menu') as HTMLElement;
const selectSearch = document.getElementById('factory-search') as HTMLInputElement;
const selectList = document.getElementById('factory-list') as HTMLElement;
let selectHighlight = 0;
const mobileLanes = document.getElementById('mobile-lanes') as HTMLElement;

const STALE_AFTER_MS = 30 * 60 * 1000;
const compact = window.matchMedia('(max-width: 900px)');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let activeIdx = 0;
let st: Snapshot | null = null;
const cache: Record<string, Snapshot> = {};
let wires: { laneId: string; path: SVGPathElement; color: number[] }[] = [];
let pulseFrame = 0;

/* ---------------- data ---------------- */

async function loadFactory(i: number): Promise<Snapshot> {
  const f = factories[i];
  if (cache[f.id]) return cache[f.id];
  const res = await fetch(f.stateUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = (await res.json()) as Snapshot;
  cache[f.id] = json;
  return json;
}

function cardsIn(laneId: string): Card[] {
  if (!st) return [];
  return st.lanes?.[laneId] ?? st.backlog?.[laneId] ?? [];
}

function allCards(): Card[] {
  return ALL_LANES.flatMap((l) => cardsIn(l.id));
}

function tickMs(): number {
  const t = st?.tick?.at ? Date.parse(st.tick.at) : NaN;
  return Number.isNaN(t) ? Date.now() : t;
}

function cardKey(c: Card): string { return String(c.pr ?? c.issue ?? '—'); }
function cardKind(c: Card): 'pull' | 'issues' { return c.pr != null ? 'pull' : 'issues'; }
function cardUrl(c: Card): string {
  if (typeof c.url === 'string' && c.url) return c.url;
  const repo = st?.repo ?? '';
  return c.pr != null ? `https://github.com/${repo}/pull/${c.pr}` : `https://github.com/${repo}/issues/${c.issue}`;
}
function cardLastAt(c: Card): string | null {
  const h = c.history ?? [];
  return (h.length ? h[h.length - 1].at : undefined) ?? c.prCreated ?? c.devStartedAt ?? null;
}
function cardTokens(c: Card): number {
  const agg = tokenTotals([{ tokens: tokensFor(c, tokensStream()) } as StatCard]);
  return agg.read + agg.write + agg.unsplit;
}
/** Raw per-card token stream for the active factory (pr-<N>/issue-<N> → rows). */
const tokensStreams: Record<string, Record<string, TokenRow[]> | null> = {};
function tokensStream(): Record<string, TokenRow[]> | null {
  return st ? tokensStreams[st.factory] ?? null : null;
}
function fmtTokens(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k';
  return String(n);
}
/** USD for the pay-as-you-go $ surfaces (same shape as the v3 board's
 * fmtUsd): sub-cent keeps 4 decimals, everything above renders as cents. */
function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n > 0 && n < 0.01) return '$' + n.toFixed(4);
  return '$' + n.toFixed(2);
}

const tokenTotalsEl = document.getElementById('token-totals') as HTMLElement;
function renderTokenTotals() {
  if (!st) return;
  // Prefer the published tokens stream (all-time, survives snapshot windows);
  // fall back to tokens embedded in snapshot cards while the stream loads.
  const fromFile = ledgerCache[ledgerKey()]?.tokens;
  const t = fromFile ?? tokenTotals(allCards());
  if (!t.legs) {
    tokenTotalsEl.textContent = 'TOKENS —';
    tokenTotalsEl.title = 'This factory does not publish per-leg token usage yet (read = prompt + cache, write = completion)';
    return;
  }
  const sum = t.read + t.write + t.unsplit;
  tokenTotalsEl.textContent =
    'TOKENS · R ' + fmtTokens(t.read) + ' · W ' + fmtTokens(t.write);
  tokenTotalsEl.title =
    (fromFile ? 'All-time token stream (data/' + factories[activeIdx].tokensAsset + ' on the factory-data branch)'
              : 'Token spend across snapshot cards') +
    ' · read = prompt + cacheRead, write = completion' +
    ' · ' + fmtTokens(sum) + ' total across ' + t.legs + ' legs' +
    (t.unsplit ? ' · +' + fmtTokens(t.unsplit) + ' rows carry no prompt/completion split' : '');
}

/* ---------------- ledger: all-time factory stats ---------------- */
// The snapshot is a live window (open work + 24h merged), so card-level
// sums miss months of factory history. The ledger restores it from two
// durable sources: the factory's published tokens stream (data/<asset>
// on the factory-data branch — accumulates every leg) and the GitHub
// search API (machine-authored merged PRs / machine-assigned closed
// issues). Sources are cached 10 min; a miss renders an honest dash.

const ledgerEl = document.getElementById('factory-ledger') as HTMLElement;
function ledgerKey(): string { return factories[activeIdx].id; }
const LEDGER_TTL_MS = 10 * 60 * 1000;
type Ledger = { tokens: TokenTotals | null; merged: number | null; issues: number | null; at: number };
const ledgerCache: Record<string, Ledger> = {};

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function loadLedger(): Promise<void> {
  if (!st) return;
  const f = factories[activeIdx];
  const repo = st.repo;
  const cached = ledgerCache[f.id];
  if (cached && Date.now() - cached.at < LEDGER_TTL_MS) { renderLedger(f.id); return; }
  const q = (s: string) => 'https://api.github.com/search/issues?q=' + encodeURIComponent(s);
  const [tokens, merged, issues] = await Promise.all([
    fetchJson(`https://raw.githubusercontent.com/${repo}/factory-data/data/${f.tokensAsset}`)
      .then((d) => {
        const map = d as Record<string, TokenRow[]>;
        tokensStreams[f.id] = map;
        return sumTokensMap(map);
      })
      .catch(() => { tokensStreams[f.id] = null; return null; }),
    fetchJson(q(`repo:${repo} is:pr is:merged ${qualifyAll('author', f.machineAuthors)}`)).then(searchCount).catch(() => null),
    fetchJson(q(`repo:${repo} is:issue is:closed ${qualifyAll('assignee', f.machineAuthors)}`)).then(searchCount).catch(() => null),
  ]);
  ledgerCache[f.id] = { tokens, merged, issues, at: Date.now() };
  renderLedger(f.id);
}

function renderLedger(id: string): void {
  const f = factories.find((x) => x.id === id);
  const l = ledgerCache[id];
  if (!f || !l) return;
  const parts: string[] = [];
  if (l.merged != null) parts.push('merged ' + l.merged + ' PRs');
  if (l.issues != null) parts.push(l.issues + ' issues done');
  if (l.tokens) {
    parts.push('R ' + fmtTokens(l.tokens.read) + ' · W ' + fmtTokens(l.tokens.write));
    parts.push(l.tokens.legs + ' legs');
  }
  ledgerEl.textContent =
    'LEDGER · ' + (parts.length ? parts.join(' · ') + ' · ALL TIME' : 'no all-time sources yet');
  ledgerEl.title =
    'All-time factory ledger (the snapshot above is a live window: open work + 24h merges)' +
    ' · merged = PRs authored by ' + f.machineAuthors.join(' / ') + ' · issues done = closed issues assigned to them' +
    ' · tokens = every leg in data/' + f.tokensAsset + ' on the factory-data branch' +
    (l.tokens ? '' : ' · this factory does not publish a tokens stream yet (dmtools-agents#1108)');
  updateMergedLabel(l.merged);
  renderTokenTotals();
  updateBottleneckChip();
}

/** Patch the merged_recent terminal label with the Σ all-time count in place. */
function updateMergedLabel(allTime: number | null): void {
  if (allTime == null) return;
  const label = svg.querySelector<SVGTextElement>('.board__label[data-lane="merged_recent"]');
  if (!label) return;
  const txt = label.textContent ?? '';
  if (txt.includes('Σ')) label.textContent = txt.replace(/ · Σ\d+.*$/, '') + ' · Σ' + allTime;
  else label.textContent = txt + ' · Σ' + allTime;
}
function humanize(ms: number): string {
  if (ms < 0) ms = 0;
  const m = Math.floor(ms / 60000);
  if (m < 1) return Math.max(1, Math.round(ms / 1000)) + 's';
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ' + (m % 60) + 'm';
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}
function since(iso: string): number { return Date.now() - new Date(iso).getTime(); }

/* ---------------- wires ---------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

/* Inline SVG icon set — no emoji/text glyphs anywhere in the UI. */
const ICON_PATHS: Record<string, string> = {
  close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  caret: '<path d="M4.5 6.5l3.5 3.5 3.5-3.5"/>',
  back: '<path d="M8 3.5L3.5 8 8 12.5M3.5 8H13"/>',
  external: '<path d="M7 3.5H3.5v9h9V9M9.5 3h3.5v3.5M12.5 3.5L7.5 8.5"/>',
  play: '<path d="M5.5 4.5l6 3.5-6 3.5z" fill="currentColor" stroke="none"/>',
  dot: '<circle cx="8" cy="8" r="3.2" fill="currentColor" stroke="none"/>',
  hourglass: '<path d="M4.5 2.5h7M4.5 13.5h7M5.8 2.5v1.2c0 1.7 4.4 2.2 4.4 4.3s-4.4 2.6-4.4 4.3v1.2M10.2 2.5v1.2c0 1.7-4.4 2.2-4.4 4.3s4.4 2.6 4.4 4.3v1.2"/>',
  alert: '<path d="M8 2.8L14.2 13H1.8z"/><path d="M8 6.8v2.7M8 11.4v.1"/>',
  errx: '<circle cx="8" cy="8" r="5.5"/><path d="M6.2 6.2l3.6 3.6M9.8 6.2l-3.6 3.6"/>',
  check: '<circle cx="8" cy="8" r="5.5"/><path d="M5.4 8.2l1.8 1.8 3.4-3.7"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
};
function icon(name: string, cls?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'iconIco' + (cls ? ' ' + cls : ''));
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (ICON_PATHS[name] ?? '') + '</g>';
  return svg;
}
function el(name: string, attrs: Record<string, string | number>, parent?: Element): SVGElement {
  const node = document.createElementNS(SVG_NS, name);
  for (const k in attrs) node.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(node);
  return node;
}
function rgb(c: number[], a?: number): string { return `rgba(${c[0]},${c[1]},${c[2]},${a ?? 1})`; }
function pad2(n: number): string { return String(n).padStart(2, '0'); }

function route(t: Terminal, padX: number, padY: number, tx: number, ty: number): string {
  if (t.side === 'left' || t.side === 'right') {
    const dir = t.side === 'left' ? -1 : 1;
    const sx = padX + dir * 40;
    let ex = tx - dir * (Math.abs(ty - padY) + 18);
    if ((dir > 0 && ex < sx) || (dir < 0 && ex > sx)) ex = sx;
    return `M ${padX} ${padY} L ${sx} ${padY} L ${ex} ${ty} L ${tx} ${ty}`;
  }
  if (Math.abs(tx - padX) < 2) return `M ${padX} ${padY} L ${tx} ${ty}`;
  // Top/bottom: straight diagonal from the cube edge, short riser into the dot.
  return `M ${padX} ${padY} L ${tx} ${ty + (t.side === 'top' ? 14 : -14)} L ${tx} ${ty}`;
}

function draw() {
  if (pulseFrame) cancelAnimationFrame(pulseFrame);
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  wires = [];
  if (compact.matches || !st) return;

  const b = board.getBoundingClientRect();
  const c = cube.getBoundingClientRect();
  svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
  svg.setAttribute('width', String(b.width));
  svg.setAttribute('height', String(b.height));

  const defs = el('defs', {}, svg);
  const filter = el('filter', { id: 'wireGlow', x: '-60%', y: '-60%', width: '220%', height: '220%' }, defs);
  el('feGaussianBlur', { stdDeviation: '3.4', result: 'b' }, filter);
  const merge = el('feMerge', {}, filter);
  el('feMergeNode', { in: 'b' }, merge);
  el('feMergeNode', { in: 'SourceGraphic' }, merge);

  terminals.forEach((t, i) => {
    const cards = cardsIn(t.laneId);
    const tx = (t.x / 100) * b.width;
    const ty = (t.y / 100) * b.height;
    let padX: number, padY: number;
    if (t.side === 'left') { padX = c.left - b.left; padY = c.top - b.top + c.height / 2 + (-66 + i * 30); }
    else if (t.side === 'right') { padX = c.right - b.left; padY = c.top - b.top + c.height / 2 + (-60 + (i - 4) * 30); }
    else {
      // Spread the pads along the cube's top edge so the up-fan doesn't merge.
      const topIdx = terminals.filter((x) => x.side === 'top').indexOf(t);
      const topCount = terminals.filter((x) => x.side === 'top').length;
      const frac = topCount > 1 ? topIdx / (topCount - 1) : 0.5;
      padX = c.left - b.left + c.width * (0.08 + 0.84 * frac);
      padY = c.top - b.top;
    }

    const color = mixColor(t.x / 100);
    const active = laneActive(t.laneId, cards, tickMs());
    const path = el('path', {
      d: route(t, padX, padY, tx, ty),
      class: 'board__wire',
      stroke: rgb(color, cards.length ? 0.45 : 0.2),
      'data-lane': t.laneId,
    }, svg);
    el('rect', { x: padX - 4, y: padY - 4, width: 8, height: 8, class: 'board__pad', stroke: rgb(color, 0.9) }, svg);

    const g = el('g', {
      class: 'board__term', 'data-lane': t.laneId, tabindex: '0', role: 'button',
      'aria-label': `${TITLES[t.laneId]} — ${cards.length} tickets`,
    }, svg);
    // Activity language: filled + glow = work in flight; hollow dashed ring =
    // cards parked/waiting (queue or stalled lane); stroke-only = empty.
    if (cards.length && active) {
      el('circle', { cx: tx, cy: ty, r: 5, fill: rgb(color, 0.35), filter: 'url(#wireGlow)' }, g);
      el('circle', { cx: tx, cy: ty, r: 3.2, fill: rgb(color, 1) }, g);
    } else if (cards.length) {
      el('circle', {
        cx: tx, cy: ty, r: 4.4, fill: '#060606', stroke: rgb(color, 0.9),
        'stroke-width': 1.4, 'stroke-dasharray': '2.6 2.2', class: 'is-waiting',
      }, g);
    } else {
      el('circle', { cx: tx, cy: ty, r: 4, fill: '#060606', stroke: rgb(color, 0.9), 'stroke-width': 1.4 }, g);
    }
    el('circle', { cx: tx, cy: ty, r: 14, fill: 'transparent', class: 'board__hit' }, g);

    // Waiting queues show how long their head has been queued.
    const wait = queueWait(t.laneId, cards, tickMs());
    // Merged lane also shows the all-time machine merge count (Σ) once the
    // ledger has loaded — the snapshot count above is a 24h window by design.
    const allTime = t.laneId === 'merged_recent' ? ledgerCache[st?.factory ?? '']?.merged : undefined;
    const baseText = `${pad2(i + 1)} · ${TITLES[t.laneId]} · ${cards.length}` +
      (allTime != null ? ' · Σ' + allTime : '');

    const label = el('text', { class: 'board__label', fill: rgb(color, cards.length ? 0.85 : 0.4), 'data-lane': t.laneId }, g);
    if (t.side === 'left') { label.setAttribute('x', String(tx + 4)); label.setAttribute('text-anchor', 'start'); label.setAttribute('y', String(ty + 15)); }
    else if (t.side === 'right') { label.setAttribute('x', String(tx - 4)); label.setAttribute('text-anchor', 'end'); label.setAttribute('y', String(ty + 15)); }
    else if (t.labelSide === 'left') { label.setAttribute('x', String(tx - 11)); label.setAttribute('text-anchor', 'end'); label.setAttribute('y', String(ty + 4)); }
    else { label.setAttribute('x', String(tx + 11)); label.setAttribute('text-anchor', 'start'); label.setAttribute('y', String(ty + 4)); }
    if (wait) {
      label.textContent = '';
      const main = document.createElementNS(SVG_NS, 'tspan');
      main.textContent = baseText;
      const clock = document.createElementNS(SVG_NS, 'tspan');
      clock.setAttribute('class', 'board__wait');
      clock.textContent = ' · ' + humanize(wait.headAgeMs);
      label.appendChild(main);
      label.appendChild(clock);
      // drawn hourglass svg just outside the text run (no emoji in svg text)
      try {
        const lx = parseFloat(label.getAttribute('x') ?? '0');
        const wMain = (main as SVGTSpanElement).getComputedTextLength();
        const wClock = (clock as SVGTSpanElement).getComputedTextLength();
        const gx = t.labelSide === 'left' ? lx - wMain - wClock - 18 : lx + wMain + wClock + 4;
        const ico = icon('hourglass', 'board__waitIco');
        ico.setAttribute('x', String(gx));
        ico.setAttribute('y', String(ty - 8));
        ico.setAttribute('width', '13');
        ico.setAttribute('height', '13');
        g.appendChild(ico);
      } catch { /* not rendered yet — text-only fallback */ }
    } else {
      label.textContent = baseText;
    }

    wires.push({ laneId: t.laneId, path: path as SVGPathElement, color });

    g.addEventListener('mouseenter', () => hot(t.laneId, true));
    g.addEventListener('mouseleave', () => hot(t.laneId, false));
    g.addEventListener('click', () => openLane(t.laneId));
    g.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openLane(t.laneId); }
    });
  });

  animateIn();
  renderTokenTotals();
  updateBottleneckChip();
  startPulses();
}

function hot(laneId: string, on: boolean) {
  const w = wires.find((x) => x.laneId === laneId);
  if (!w) return;
  w.path.classList.toggle('is-hot', on);
  const label = svg.querySelector(`.board__label[data-lane="${laneId}"]`);
  if (label) label.classList.toggle('is-hot', on);
}

function animateIn() {
  wires.forEach((w, i) => {
    if (reduceMotion) return;
    const len = w.path.getTotalLength();
    w.path.style.transition = 'none';
    w.path.style.strokeDasharray = String(len);
    w.path.style.strokeDashoffset = String(len);
    void w.path.getBoundingClientRect();
    w.path.style.transition = `stroke-dashoffset 850ms cubic-bezier(0.22,0.61,0.36,1) ${150 + i * 50}ms`;
    w.path.style.strokeDashoffset = '0';
  });
}

function startPulses() {
  if (reduceMotion) return;
  // A traveling pulse means work is genuinely in flight on that leg:
  // non-empty AND active per boardStats (storage lanes and parked cards
  // never pulse — waiting is drawn as a hollow ring instead).
  const now = tickMs();
  const travelers = wires
    .filter((w) => laneActive(w.laneId, cardsIn(w.laneId), now))
    .map((w, i) => {
    const dot = el('circle', { r: 2.4, fill: rgb(w.color, 0.95), filter: 'url(#wireGlow)', class: 'board__pulse' }, svg);
    return { dot, path: w.path, offset: i * 0.29, speed: 2400 + (i % 5) * 380 };
  });
  const t0 = performance.now();
  const tick = (now: number) => {
    travelers.forEach((t) => {
      const len = t.path.getTotalLength();
      const pos = (((now - t0) / t.speed + t.offset) % 1) * len;
      const pt = t.path.getPointAtLength(pos);
      t.dot.setAttribute('cx', String(pt.x));
      t.dot.setAttribute('cy', String(pt.y));
    });
    pulseFrame = requestAnimationFrame(tick);
  };
  pulseFrame = requestAnimationFrame(tick);
}

function updateStatus() {
  if (!st) { statusEl.textContent = '—'; return; }
  const age = since(st.tick.at);
  const stale = age > STALE_AFTER_MS;
  statusEl.textContent = (stale ? 'STALE · ' : 'LIVE · ') + humanize(age) + ' ago';
  statusEl.classList.toggle('is-stale', stale);
}

/* ---------------- modal: lane view ---------------- */

/** Every card in the snapshot: all lanes + backlog columns. */
function snapshotCards(): Card[] {
  if (!st) return [];
  const out: Card[] = [];
  for (const lane of ALL_LANES) out.push(...(st.lanes[lane.id] ?? []));
  return out;
}

/** AVG dwell strip in the lane header: how long cards spend in this lane. */
function renderLaneAvg(laneId: string) {
  const strip = document.getElementById('lane-avg') as HTMLElement;
  strip.innerHTML = '';
  if (!st) return;
  const now = Date.now();
  const d = laneDwell(snapshotCards(), laneId, now);
  // Merged lane: history never contains a 'merged_recent' state — the
  // meaningful numbers are lead times of the merged cards themselves.
  if (laneId === 'merged_recent') {
    if (!d.lead || !d.lead.n) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.title = 'Across the merged PRs in the snapshot (24h window). Lead = first seen → merged.';
    var chips: [string, string][] = [
      ['merged (24h)', d.lead.n + ' PR' + (d.lead.n === 1 ? '' : 's')],
      ['avg lead', humanize(d.lead.avgMs)],
      ['median lead', humanize(d.lead.medianMs)],
      ['max lead', humanize(d.lead.maxMs)],
    ];
  } else {
    if (!d.n) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.title = 'Across every snapshot card that passed this lane (open work + 24h merged).' +
      ' Dwell = total time a card spent in this lane.';
    var chips: [string, string][] = [
      ['through lane', d.n + ' card' + (d.n === 1 ? '' : 's')],
      ['avg dwell', humanize(d.avgMs)],
      ['median dwell', humanize(d.medianMs)],
      ['max dwell', humanize(d.maxMs)],
    ];
    if (d.lead) {
      chips.push(['avg lead → merge', humanize(d.lead.avgMs)]);
      chips.push(['median lead', humanize(d.lead.medianMs)]);
    }
  }
  chips.forEach(([k, v]) => {
    const chip = document.createElement('div');
    chip.className = 'laneAvg__chip';
    const kk = document.createElement('span');
    kk.className = 'laneAvg__k';
    kk.textContent = k;
    const vv = document.createElement('span');
    vv.className = 'laneAvg__v';
    vv.textContent = v;
    chip.appendChild(kk);
    chip.appendChild(vv);
    strip.appendChild(chip);
  });
}

function openLane(laneId: string) {
  if (!st) return;
  showLaneView();
  const cards = cardsIn(laneId);
  (document.getElementById('lane-eyebrow') as HTMLElement).textContent =
    'LANE · ' + st.factory.toUpperCase();
  (document.getElementById('lane-title') as HTMLElement).textContent =
    TITLES[laneId] ?? laneId;
  const allTime = ledgerCache[ledgerKey()]?.merged;
  (document.getElementById('lane-summary') as HTMLElement).textContent =
    cards.length + ' ticket' + (cards.length === 1 ? '' : 's') + ' · snapshot ' + humanize(since(st.tick.at)) + ' ago' +
    (laneId === 'merged_recent' && allTime != null ? ' · ' + allTime + ' merged all-time' : '');
  renderLaneAvg(laneId);
  const box = document.getElementById('lane-tickets') as HTMLElement;
  box.innerHTML = '';
  if (!cards.length) {
    const p = document.createElement('p');
    p.className = 'phaseModal__empty';
    p.textContent = 'Empty lane — nothing in flight here right now.';
    box.appendChild(p);
  }
  cards.forEach((c) => box.appendChild(ticketCard(c, laneId)));
  if (laneId === 'merged_recent') appendMergedArchive(box);
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  (modal.querySelector('.phaseModal__close') as HTMLElement | null)?.focus();
}

/* ---------------- merged archive (beyond the 24h snapshot window) ---------------- */

type ArchiveState = { total: number | null; items: ArchiveRow[] | null; at: number };
const archiveCache: Record<string, ArchiveState> = {};
const ARCHIVE_TTL_MS = 10 * 60 * 1000;
let archiveSeq = 0;

async function fetchMergedArchive(): Promise<ArchiveState> {
  const f = factories[activeIdx];
  const repo = st?.repo ?? '';
  const cached = archiveCache[f.id];
  if (cached && Date.now() - cached.at < ARCHIVE_TTL_MS) return cached;
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const q = 'https://api.github.com/search/issues?q=' + encodeURIComponent(
    `repo:${repo} is:pr is:merged ${qualifyAll('author', f.machineAuthors)} merged:>${since}`) + '&per_page=100';
  let parsed: MergedArchive | null = null;
  try {
    parsed = mergedArchiveFromSearch(await fetchJson(q));
  } catch { parsed = null; }
  const next: ArchiveState = parsed
    ? { total: parsed.total, items: parsed.items, at: Date.now() }
    : { total: null, items: null, at: Date.now() };
  archiveCache[f.id] = next;
  return next;
}

async function appendMergedArchive(box: HTMLElement) {
  const seq = ++archiveSeq;
  const section = document.createElement('div');
  section.className = 'arcBox';
  const head = document.createElement('div');
  head.className = 'arcBox__head';
  head.textContent = 'ARCHIVE · BEYOND 24H';
  const body = document.createElement('div');
  body.className = 'arcBox__body';
  body.textContent = 'Loading merged history…';
  section.appendChild(head);
  section.appendChild(body);
  box.appendChild(section);
  const a = await fetchMergedArchive();
  if (seq !== archiveSeq || modal.hidden) return; // lane changed / closed meanwhile
  body.innerHTML = '';
  if (!a.items) {
    body.textContent = 'Merged history unavailable right now (GitHub rate limit).';
    return;
  }
  if (!a.items.length) {
    body.textContent = 'No merges by the machine in the last 30 days.';
    return;
  }
  const allTime = ledgerCache[factories[activeIdx].id]?.merged;
  head.textContent = 'ARCHIVE · BEYOND 24H — ' + a.items.length + ' merges in 30d' + (allTime != null ? ' · ' + allTime + ' all-time' : '');
  const list = document.createElement('div');
  list.className = 'arcList';

  // Throughput dashboard: per-day sparkline + derived metrics from the same payload.
  const nowMs = Date.now();
  const perDay = mergesPerDay(a.items, 30, nowMs);
  const dayStats = mergeDayStats(a.items, 30, nowMs);
  const leads = a.items.map((r) => r.leadMs).filter((v): v is number => typeof v === 'number' && v > 0);
  const maxN = Math.max(1, ...perDay.map((d) => d.n));
  const dash = document.createElement('div');
  dash.className = 'arcDash';
  const sparkWrap = document.createElement('div');
  const spark = document.createElement('div');
  spark.className = 'arcSpark';
  perDay.forEach((d) => {
    const bar = document.createElement('span');
    bar.className = 'arcSpark__bar' + (dayStats.best && d.date === dayStats.best.date ? ' is-best' : '');
    bar.style.height = d.n ? Math.max(8, Math.round((d.n / maxN) * 100)) + '%' : '2px';
    bar.title = d.date + ' · ' + d.n + ' merge' + (d.n === 1 ? '' : 's');
    spark.appendChild(bar);
  });
  const axis = document.createElement('div');
  axis.className = 'arcSpark__axis';
  axis.innerHTML = '<span>' + perDay[0].date + '</span><span>merges / day · 30d</span><span>' + perDay[29].date + '</span>';
  sparkWrap.appendChild(spark);
  sparkWrap.appendChild(axis);
  const chips = document.createElement('div');
  chips.className = 'arcChips';
  const chipPairs: [string, string, string][] = [
    ['merges 30d', String(dayStats.total), ''],
    ['avg / day', dayStats.perDay.toFixed(1), ''],
    ['best day', dayStats.best ? dayStats.best.date + ' · ' + dayStats.best.n : '—', dayStats.best ? dayStats.best.n + ' merges on ' + dayStats.best.date : ''],
    ['median lead', leads.length ? humanize(medianMs(leads)) : '—', 'created → merged, across archived PRs that report both stamps'],
    ['avg lead', leads.length ? humanize(leads.reduce((x, y) => x + y, 0) / leads.length) : '—', 'created → merged, 30d archive'],
  ];
  chipPairs.forEach(([k, v, tip]) => {
    const chip = document.createElement('div');
    chip.className = 'arcChip';
    if (tip) chip.title = tip;
    const kk = document.createElement('span');
    kk.className = 'arcChip__k';
    kk.textContent = k;
    const vv = document.createElement('span');
    vv.className = 'arcChip__v';
    vv.textContent = v;
    chip.appendChild(kk);
    chip.appendChild(vv);
    chips.appendChild(chip);
  });
  dash.appendChild(sparkWrap);
  dash.appendChild(chips);
  body.appendChild(dash);
  a.items.forEach((r) => {
    const row = document.createElement('a');
    row.className = 'arcRow';
    row.href = cardUrl({ pr: r.num });
    row.target = '_blank';
    row.rel = 'noopener';
    const id = document.createElement('span');
    id.className = 'arcRow__id';
    id.textContent = '#' + r.num;
    const title = document.createElement('span');
    title.className = 'arcRow__title';
    title.textContent = r.title;
    const when = document.createElement('span');
    when.className = 'arcRow__when';
    when.textContent = r.at ? new Date(r.at).toISOString().slice(5, 10) : '—';
    row.appendChild(id);
    row.appendChild(title);
    row.appendChild(when);
    list.appendChild(row);
  });
  body.appendChild(list);
}

function showLaneView() {
  (document.getElementById('lane-view') as HTMLElement).hidden = false;
  (document.getElementById('ticket-view') as HTMLElement).hidden = true;
  (document.getElementById('bottleneck-view') as HTMLElement).hidden = true;
  const anView = document.getElementById('analytics-view') as HTMLElement | null;
  if (anView) anView.hidden = true;
}

function badgeChip(label: string): HTMLElement {
  const chip = document.createElement('span');
  chip.className = 'phaseModal__chip' + (badgeLabels.includes(label) ? ' phaseModal__chip--route' : '');
  chip.textContent = label;
  return chip;
}

function ticketCard(c: Card, laneId: string): HTMLElement {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'tkCard';

  const head = document.createElement('div');
  head.className = 'tkCard__head';
  const id = document.createElement('span');
  id.className = 'tkCard__id';
  id.textContent = '#' + cardKey(c);
  head.appendChild(id);
  (c.labels ?? []).slice(0, 3).forEach((l) => head.appendChild(badgeChip(l)));
  const dur = document.createElement('span');
  dur.className = 'tkCard__dur';
  const lastAt = cardLastAt(c);
  dur.textContent = lastAt ? humanize(since(lastAt)) : '—';
  head.appendChild(dur);

  const title = document.createElement('p');
  title.className = 'tkCard__title';
  title.textContent = c.title ?? '(untitled)';

  const foot = document.createElement('div');
  foot.className = 'tkCard__foot';
  const status = document.createElement('span');
  status.className = 'tkCard__status';
  const tok = cardTokens(c);
  status.appendChild(icon('play'));
  const statusTxt = document.createElement('span');
  statusTxt.className = 'tkCard__statusTxt';
  statusTxt.textContent = (c.assignee ?? c.author ?? '—') + (tok ? ' · ' + fmtTokens(tok) + ' tok' : '');
  status.appendChild(statusTxt);
  foot.appendChild(status);
  foot.appendChild(historyRail(c));

  card.appendChild(head);
  card.appendChild(title);
  card.appendChild(foot);
  card.addEventListener('click', () => { ticketFrom = 'lane'; openTicket(c, laneId); });
  return card;
}

function historyRail(c: Card): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tkRail';
  const h = c.history ?? [];
  h.forEach((_entry, i) => {
    if (i > 0) {
      const line = document.createElement('span');
      line.className = 'tkRail__line';
      wrap.appendChild(line);
    }
    const dot = document.createElement('span');
    const isLast = i === h.length - 1;
    dot.className = 'tkRail__dot' + (isLast ? ' is-here' : '');
    dot.title = h[i].state + (h[i].at ? ' · ' + h[i].at.slice(0, 16).replace('T', ' ') : '');
    wrap.appendChild(dot);
  });
  return wrap;
}


/* ---------------- per-phase links to GitHub Actions runs ---------------- */

const runsCache = new Map<string, { runs: WorkflowRun[]; at: number; failed: boolean }>();
const RUNS_TTL_MS = 5 * 60 * 1000;

async function fetchRuns(sha: string): Promise<WorkflowRun[] | null> {
  const hit = runsCache.get(sha);
  if (hit && Date.now() - hit.at < RUNS_TTL_MS) return hit.failed ? null : hit.runs;
  try {
    const res = await fetch('https://api.github.com/repos/' + st?.repo + '/actions/runs?head_sha=' + sha + '&per_page=100', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const runs = workflowRuns(await res.json());
    runsCache.set(sha, { runs, at: Date.now(), failed: false });
    return runs;
  } catch {
    runsCache.set(sha, { runs: [], at: Date.now(), failed: true });
    return null;
  }
}

const teammateRunsCache = new Map<string, { runs: WorkflowRun[]; at: number; failed: boolean }>();

async function fetchTeammateRuns(): Promise<WorkflowRun[] | null> {
  const repo = st?.repo ?? '';
  if (!repo) return null;
  const hit = teammateRunsCache.get(repo);
  if (hit && Date.now() - hit.at < RUNS_TTL_MS) return hit.failed ? null : hit.runs;
  try {
    const res = await fetch('https://api.github.com/repos/' + repo + '/actions/workflows/ai-teammate.yml/runs?per_page=100', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const runs = workflowRuns(await res.json());
    teammateRunsCache.set(repo, { runs, at: Date.now(), failed: false });
    return runs;
  } catch {
    teammateRunsCache.set(repo, { runs: [], at: Date.now(), failed: true });
    return null;
  }
}

function renderLegTimings(box: HTMLElement, groups: LegGroupAg[], fallbackTokens: TokenRow[]) {
  box.innerHTML = '';
  if (!groups.length) {
    if (!fallbackTokens.length) {
      const p = document.createElement('p');
      p.className = 'phaseModal__empty';
      p.textContent = 'No agent leg runs recorded for this card yet.';
      box.appendChild(p);
      return;
    }
    const counts: Record<string, TokenRow[]> = {};
    fallbackTokens.forEach((t) => {
      const k = t.leg || 'leg';
      (counts[k] = counts[k] ?? []).push(t);
    });
    Object.entries(counts).forEach(([leg, rows]) => {
      const row = document.createElement('div');
      row.className = 'tkFlow';
      const rowTop = document.createElement('div');
      rowTop.className = 'tkFlow__row';
      const label = document.createElement('span');
      label.className = 'tkFlow__label';
      label.textContent = leg;
      const visits = document.createElement('span');
      visits.className = 'tkFlow__visits';
      visits.textContent = '×' + rows.length;
      rowTop.appendChild(label);
      rowTop.appendChild(visits);
      const itemsWrap = document.createElement('div');
      itemsWrap.className = 'tkLegItems';
      rows.forEach((r, idx) => {
        const chip = document.createElement('span');
        chip.className = 'tkLegChip';
        const idxEl = document.createElement('span');
        idxEl.className = 'tkLegChip__idx';
        idxEl.textContent = leg + ' #' + (idx + 1);
        const whenEl = document.createElement('span');
        whenEl.className = 'tkLegChip__when';
        whenEl.textContent = r.at ? r.at.slice(5, 16).replace('T', ' ') : '—';
        chip.appendChild(idxEl);
        chip.appendChild(whenEl);
        itemsWrap.appendChild(chip);
      });
      row.appendChild(rowTop);
      row.appendChild(itemsWrap);
      box.appendChild(row);
    });
    return;
  }
  const maxTotal = Math.max(1, ...groups.map((g) => g.totalMs));
  groups.forEach((g) => {
    const row = document.createElement('div');
    row.className = 'tkFlow';
    const rowTop = document.createElement('div');
    rowTop.className = 'tkFlow__row';
    const label = document.createElement('span');
    label.className = 'tkFlow__label';
    label.textContent = g.leg;
    const visits = document.createElement('span');
    visits.className = 'tkFlow__visits';
    visits.textContent = g.runs.length > 1 ? '×' + g.runs.length : '×1';
    const avg = document.createElement('span');
    avg.className = 'tkFlow__avg';
    avg.title = 'average duration per ' + g.leg + ' leg';
    avg.textContent = 'avg ' + humanize(g.avgMs);
    const total = document.createElement('span');
    total.className = 'tkFlow__total';
    total.title = 'sum of all ' + g.leg + ' legs';
    total.textContent = 'Σ ' + humanize(g.totalMs);
    rowTop.appendChild(label);
    rowTop.appendChild(visits);
    rowTop.appendChild(avg);
    rowTop.appendChild(total);
    const bar = document.createElement('div');
    bar.className = 'tkFlow__bar';
    const fill = document.createElement('span');
    fill.className = 'hue--' + g.leg;
    fill.style.width = Math.max(4, Math.round((g.totalMs / maxTotal) * 100)) + '%';
    bar.appendChild(fill);
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'tkLegItems';
    g.runs.forEach((r) => {
      const a = document.createElement('a');
      a.className = 'tkLegChip';
      a.href = r.url;
      a.target = '_blank';
      a.rel = 'noopener';
      const hh = new Date(r.startedMs).toISOString().slice(11, 16);
      a.title = g.leg + ' #' + r.index + ' (' + r.anchor + ') · ' + humanize(r.durMs) + (r.running ? ' (running)' : '') + ' · started ' + hh + ' UTC — open GitHub Actions run';
      const idxEl = document.createElement('span');
      idxEl.className = 'tkLegChip__idx';
      idxEl.textContent = g.leg + ' #' + r.index;
      const durEl = document.createElement('span');
      durEl.className = 'tkLegChip__dur';
      durEl.textContent = humanize(r.durMs) + (r.running ? '…' : '');
      const whenEl = document.createElement('span');
      whenEl.className = 'tkLegChip__when';
      whenEl.textContent = hh;
      a.appendChild(idxEl);
      a.appendChild(durEl);
      a.appendChild(whenEl);
      itemsWrap.appendChild(a);
    });
    row.appendChild(rowTop);
    row.appendChild(bar);
    row.appendChild(itemsWrap);
    box.appendChild(row);
  });
}

function runLink(r: WorkflowRun): HTMLElement {
  const a = document.createElement('a');
  a.className = 'tkRuns__link';
  a.href = r.url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.title = r.name + (r.endMs ? ' · ' + humanize(r.endMs - r.startedMs) : ' · running') + ' · started ' + new Date(r.startedMs).toISOString().slice(11, 19) + ' UTC — opens the run on GitHub';
  a.appendChild(icon('external'));
  const txt = document.createElement('span');
  txt.textContent = r.name || 'run';
  a.appendChild(txt);
  return a;
}

function decorateRunWithLinks(row: HTMLElement, runs: WorkflowRun[] | null, startMs: number, endMs: number, branchFallback: string | null) {
  const slot = document.createElement('span');
  slot.className = 'tkRuns';
  const inWindow = runs ? runsInWindow(runs, startMs, endMs) : [];
  if (inWindow.length) {
    const shown = inWindow.slice(0, 3);
    shown.forEach((r) => slot.appendChild(runLink(r)));
    if (inWindow.length > shown.length) {
      const more = document.createElement('span');
      more.className = 'tkRuns__more';
      more.textContent = '+' + (inWindow.length - shown.length);
      more.title = inWindow.slice(3).map((r) => r.name).join(', ');
      slot.appendChild(more);
    }
  } else if (runs) {
    // no runs in this window — nothing to link
    return;
  } else if (branchFallback) {
    const a = document.createElement('a');
    a.className = 'tkRuns__link';
    a.href = branchFallback;
    a.target = '_blank';
    a.rel = 'noopener';
    a.title = 'Workflow runs for this branch on GitHub';
    a.appendChild(icon('external'));
    const txt = document.createElement('span');
    txt.textContent = 'runs';
    a.appendChild(txt);
    slot.appendChild(a);
  } else {
    return;
  }
  row.appendChild(slot);
}

/* ---------------- modal: ticket drawer view ---------------- */

/** Phase family → timeline color class (dev / validate / review / queue / merged). */
function timelineHue(state: string): string {
  if (['development', 'pr_created', 'assigned', 'agent:dev queued'].includes(state)) return 'hue--dev';
  if (['pr_validation', 'validating'].includes(state)) return 'hue--validate';
  if (state === 'review' || state.includes('review')) return 'hue--review';
  if (['merged_recent', 'merged'].includes(state)) return 'hue--merged';
  if (['approved_queue', 'queued'].includes(state)) return 'hue--queue';
  return 'hue--hold'; // inbox, blocked, anything else
}

function openTicket(c: Card, laneId: string) {
  (document.getElementById('lane-view') as HTMLElement).hidden = true;
  (document.getElementById('ticket-view') as HTMLElement).hidden = false;
  (document.getElementById('bottleneck-view') as HTMLElement).hidden = true;
  const anView = document.getElementById('analytics-view') as HTMLElement | null;
  if (anView) anView.hidden = true;

  (document.getElementById('ticket-eyebrow') as HTMLElement).textContent =
    'TICKET · ' + (st?.factory ?? '').toUpperCase() + ' · ' + cardKind(c).toUpperCase() + ' #' + cardKey(c);
  (document.getElementById('ticket-title') as HTMLElement).textContent = '#' + cardKey(c) + ' — ' + (c.title ?? '');
  (document.getElementById('ticket-gh') as HTMLElement).setAttribute('href', cardUrl(c));

  const chips = document.getElementById('ticket-chips') as HTMLElement;
  chips.innerHTML = '';
  (c.labels ?? []).forEach((l) => chips.appendChild(badgeChip(l)));
  if (c.author) chips.appendChild(badgeChip('author: ' + c.author));
  if (c.assignee) chips.appendChild(badgeChip('assignee: ' + c.assignee));
  if (c.branch) chips.appendChild(badgeChip(c.branch));

  const history = document.getElementById('ticket-history') as HTMLElement;
  history.innerHTML = '';
  const h = c.history ?? [];
  const nowMs = Date.now();
  const spans = histSpans(h, nowMs, c.mergedAt ?? null);
  const phases = phaseAggregate(spans);
  const maxPhase = Math.max(1, ...phases.map((p) => p.totalMs));

  // Aggregated flow: one row per phase with visits / avg / total — rework visible at a glance.
  const flow = document.getElementById('ticket-flow') as HTMLElement;
  flow.innerHTML = '';
  if (!phases.length) {
    const p = document.createElement('p');
    p.className = 'phaseModal__empty';
    p.textContent = 'No phase history recorded yet.';
    flow.appendChild(p);
  }
  phases.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'tkFlow' + (p.state === h[h.length - 1]?.state ? ' is-here' : '');
    const rowTop = document.createElement('div');
    rowTop.className = 'tkFlow__row';
    const label = document.createElement('span');
    label.className = 'tkFlow__label';
    label.textContent = p.state;
    const visits = document.createElement('span');
    visits.className = 'tkFlow__visits';
    visits.textContent = p.visits > 1 ? '×' + p.visits : '';
    const avg = document.createElement('span');
    avg.className = 'tkFlow__avg';
    avg.title = 'avg per visit';
    avg.textContent = 'avg ' + humanize(p.avgMs);
    const total = document.createElement('span');
    total.className = 'tkFlow__total';
    total.textContent = humanize(p.totalMs);
    rowTop.appendChild(label); rowTop.appendChild(visits); rowTop.appendChild(avg); rowTop.appendChild(total);
    const bar = document.createElement('div');
    bar.className = 'tkFlow__bar';
    const fill = document.createElement('span');
    fill.style.width = Math.max(4, Math.round((p.totalMs / maxPhase) * 100)) + '%';
    bar.appendChild(fill);
    row.appendChild(rowTop); row.appendChild(bar);
    flow.appendChild(row);
  });

  // Proportional timeline: one stacked bar, every visit to scale.
  const tl = document.getElementById('ticket-timeline') as HTMLElement;
  tl.innerHTML = '';
  if (spans.length) {
    const bar = document.createElement('div');
    bar.className = 'tkTimeline';
    spans.forEach((s) => {
      const seg = document.createElement('span');
      seg.className = 'tkTimeline__seg ' + timelineHue(s.state);
      seg.style.flexGrow = String(Math.max(1, s.durMs / 1000));
      const hh = s.startMs ? new Date(s.startMs).toISOString().slice(11, 16) : '—';
      seg.title = s.state + ' · ' + humanize(s.durMs) + ' · from ' + hh + ' UTC';
      bar.appendChild(seg);
    });
    tl.appendChild(bar);
    const legend = document.createElement('p');
    legend.className = 'tkTimeline__legend';
    legend.textContent = spans.length + ' phase' + (spans.length === 1 ? '' : 's') +
      (c.mergedAt ? ' · ends at merge' : ' · ends now') + ' · hover for detail';
    tl.appendChild(legend);
  } else {
    const p = document.createElement('p');
    p.className = 'phaseModal__empty';
    p.textContent = 'Timeline unavailable (no timestamps).';
    tl.appendChild(p);
  }

  const maxDur = Math.max(1, ...spans.map((s) => s.durMs));
  const histRows: { li: HTMLElement; startMs: number; endMs: number }[] = [];
  h.forEach((entry, i) => {
    const next = h[i + 1]?.at;
    const dur = entry.at ? (next ? new Date(next).getTime() - new Date(entry.at).getTime() : since(entry.at)) : null;
    const startMs = entry.at ? Date.parse(entry.at) : NaN;
    const endMs = next ? Date.parse(next) : (c.mergedAt ? Date.parse(c.mergedAt) : Date.now());
    const li = document.createElement('li');
    li.className = 'tkHist' + (i === h.length - 1 ? ' is-here' : '');
    const row = document.createElement('div');
    row.className = 'tkHist__row';
    const label = document.createElement('span');
    label.className = 'tkHist__label';
    label.textContent = entry.state;
    const when = document.createElement('code');
    when.textContent = entry.at ? entry.at.slice(5, 16).replace('T', ' ') : '—';
    const durEl = document.createElement('span');
    durEl.className = 'tkHist__dur';
    durEl.textContent = dur != null ? humanize(dur) : '—';
    row.appendChild(label); row.appendChild(when); row.appendChild(durEl);
    const bar = document.createElement('div');
    bar.className = 'tkHist__bar';
    const fill = document.createElement('span');
    if (dur != null) fill.style.width = Math.round((dur / maxDur) * 100) + '%';
    bar.appendChild(fill);
    li.appendChild(row); li.appendChild(bar);
    history.appendChild(li);
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) histRows.push({ li, startMs, endMs });
  });
  const raw = document.getElementById('ticket-raw') as HTMLDetailsElement;
  raw.open = false;
  const summary = raw.querySelector('summary') as HTMLElement;
  summary.innerHTML = '';
  summary.appendChild(icon('play', 'tkRawChev'));
  const summaryTxt = document.createElement('span');
  summaryTxt.textContent = 'Raw history · ' + h.length + ' transition' + (h.length === 1 ? '' : 's');
  summary.appendChild(summaryTxt);
  if (c.head && st) {
    const fb = c.branch
      ? 'https://github.com/' + st.repo + '/actions?query=branch%3A' + encodeURIComponent('"' + c.branch + '"')
      : null;
    fetchRuns(c.head).then((runs) => {
      if (modal.hidden) return;
      histRows.forEach((r) => decorateRunWithLinks(r.li, runs, r.startMs, r.endMs, fb));
      raw.title = runs && runs.length
        ? runs.length + ' workflow runs on this head — per-phase links open the matching run'
        : runs ? 'No runs for this head sha — links fall back to the branch run list'
               : 'GitHub API rate-limited — links fall back to the branch run list';
    });
  }

  const tokensBox = document.getElementById('ticket-tokens') as HTMLElement;
  tokensBox.innerHTML = '';
  const tokens = tokensFor(c, tokensStream());
  const legsBox = document.getElementById('ticket-legs') as HTMLElement | null;
  if (legsBox) {
    renderLegTimings(legsBox, [], tokens);
    fetchTeammateRuns().then((tmRuns) => {
      if (modal.hidden) return;
      if (tmRuns) {
        const { groups } = teammateLegTimings(tmRuns, c, Date.now());
        renderLegTimings(legsBox, groups, tokens);
      }
    });
  }
  if (!tokens.length) {
    const p = document.createElement('p');
    p.className = 'phaseModal__empty';
    p.textContent = 'No token spend recorded for this card yet.';
    tokensBox.appendChild(p);
  } else {
    const table = document.createElement('table');
    table.className = 'tkTokens';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Leg</th><th>Model</th><th>Read</th><th>Write</th><th>Tokens</th><th>Cache read</th></tr>';
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    tokens.forEach((t) => {
      const tr = document.createElement('tr');
      const splitless = t.prompt == null && t.completion == null;
      const read = (t.prompt ?? 0) + (t.cacheRead ?? 0);
      const rowTotal = rowTotalTokens(t);
      const cells = [
        t.leg, t.model ?? '—',
        splitless ? '—' : fmtTokens(read),
        splitless ? '—' : fmtTokens(t.completion ?? 0),
        fmtTokens(rowTotal), t.cacheRead ? fmtTokens(t.cacheRead) : '—',
      ];
      cells.forEach((v) => {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tokensBox.appendChild(table);
    const agg = tokenTotals([{ tokens } as StatCard]);
    const totalSum = agg.read + agg.write + agg.unsplit;
    const total = document.createElement('p');
    total.className = 'phaseModal__empty';
    total.textContent = 'Total: ' + fmtTokens(totalSum) + ' tokens across ' + tokens.length + ' legs · R ' + fmtTokens(agg.read) + ' / W ' + fmtTokens(agg.write) + (agg.unsplit ? ' / +' + fmtTokens(agg.unsplit) + ' unsplit' : '') + ' · model ' + (tokens[tokens.length - 1]?.model ?? '—');
    tokensBox.appendChild(total);
  }

  const rework = reworkLoopsOf(c, tokens);
  const stats = document.getElementById('ticket-stats') as HTMLElement;
  stats.innerHTML = '';
  const totalMs = spans.length ? spans[spans.length - 1].endMs - spans[0].startMs : null;
  const pairs: [string, string][] = [
    [c.mergedAt ? 'Lead → merge' : 'Lead time', totalMs != null ? humanize(totalMs) : '—'],
    ['Phase visits', String(h.length)],
    ['Rework loops', '×' + rework],
  ];
  pairs.forEach(([k, v]) => {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    stats.appendChild(dt);
    stats.appendChild(dd);
  });

  (document.getElementById('ticket-gh') as HTMLElement).setAttribute('href', cardUrl(c));
  (document.getElementById('ticket-back') as HTMLElement).onclick = () => { if (ticketFrom === 'bn') openBottlenecks(); else openLane(laneId); };
}


/* ---------------- bottlenecks: stuck / failing / delivered today ---------------- */

const BN_STUCK_MS = 45 * 60 * 1000;      // pipeline lanes: a stall is 45m without movement
const BN_STUCK_STORAGE_MS = 6 * 3600000;  // storage/backlog: neglect is 6h without movement
const BN_PIPELINE = new Set(['development', 'pr_created', 'pr_validation', 'review', 'validating']);
const bnBtn = document.getElementById('bottleneck-btn') as HTMLButtonElement;
let ticketFrom: 'lane' | 'bn' = 'lane';

/** Every card paired with the lane it sits in right now. */
function laneCardPairs(): { lane: string; card: Card }[] {
  if (!st) return [];
  const out: { lane: string; card: Card }[] = [];
  for (const lane of ALL_LANES) for (const card of st.lanes[lane.id] ?? []) out.push({ lane: lane.id, card });
  return out;
}

function stuckNow(pairs: { lane: string; card: Card }[], now: number) {
  const f = factories[activeIdx];
  const live = pairs.filter((p) => p.lane !== 'merged_recent');
  const pipeline = live.filter((p) => BN_PIPELINE.has(p.lane) && isMachinePipelineCard(p.card, p.lane, f.machineAuthors));
  const storage = live.filter((p) => !BN_PIPELINE.has(p.lane) && isMachinePipelineCard(p.card, p.lane, f.machineAuthors));
  return [
    ...stuckCards(pipeline, now, BN_STUCK_MS),
    ...stuckCards(storage, now, BN_STUCK_STORAGE_MS),
  ].sort((a, b) => b.ageMs - a.ageMs);
}

function updateBottleneckChip() {
  if (!st) return;
  const f = factories[activeIdx];
  const now = Date.now();
  const pairs = laneCardPairs();
  const stuck = stuckNow(pairs, now);
  const errs = errorCards(pairs.filter((p) => p.lane !== 'merged_recent' && isMachinePipelineCard(p.card, p.lane, f.machineAuthors)));
  const done = deliveredToday(pairs.map((p) => p.card), now);
  const set = (id: string, n: number) => {
    const el = document.getElementById(id) as HTMLElement | null;
    if (el) { el.textContent = n > 99 ? '99+' : String(n); el.classList.toggle('is-hot', n > 0); }
  };
  set('bn-stuck', stuck.length);
  set('bn-err', errs.length);
  set('bn-done', done.length);
}

function bnRow(num: number | undefined, issue: number | undefined, title: string, meta: string, metaCls: string, lane: string, card: Card): HTMLElement {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'bnRow';
  const id = document.createElement('span');
  id.className = 'bnRow__id';
  id.textContent = '#' + (num ?? issue ?? '—');
  const ttl = document.createElement('span');
  ttl.className = 'bnRow__title';
  ttl.textContent = title;
  ttl.title = title;
  const laneEl = document.createElement('span');
  laneEl.className = 'bnRow__lane';
  laneEl.textContent = TITLES[lane] ?? lane;
  const metaEl = document.createElement('span');
  metaEl.className = 'bnRow__meta ' + metaCls;
  metaEl.textContent = meta;
  row.appendChild(id); row.appendChild(ttl); row.appendChild(laneEl); row.appendChild(metaEl);
  row.addEventListener('click', () => { ticketFrom = 'bn'; openTicket(card, lane); });
  return row;
}

function bnEmpty(box: HTMLElement, text: string) {
  const p = document.createElement('p');
  p.className = 'phaseModal__empty';
  p.textContent = text;
  box.appendChild(p);
}

function openBottlenecks() {
  if (!st) return;
  const f = factories[activeIdx];
  (document.getElementById('lane-view') as HTMLElement).hidden = true;
  (document.getElementById('ticket-view') as HTMLElement).hidden = true;
  (document.getElementById('bottleneck-view') as HTMLElement).hidden = false;
  const anView = document.getElementById('analytics-view') as HTMLElement | null;
  if (anView) anView.hidden = true;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  (modal.querySelector('.phaseModal__close') as HTMLElement | null)?.focus();
  (document.getElementById('bn-eyebrow') as HTMLElement).textContent =
    'BOTTLENECKS · ' + st.factory.toUpperCase() + ' · snapshot ' + humanize(since(st.tick.at)) + ' ago';
  const now = Date.now();
  const pairs = laneCardPairs();

  const stuck = stuckNow(pairs, now);
  const stuckBox = document.getElementById('bn-stuck-list') as HTMLElement;
  stuckBox.innerHTML = '';
  if (!stuck.length) bnEmpty(stuckBox, 'Nothing stuck — every active machine card moved in the last 45m.');
  stuck.slice(0, 8).forEach((sItem) => {
    const card = pairs.find((p) => (p.card.pr ?? p.card.issue) === (sItem.pr ?? sItem.issue) && p.lane === sItem.lane)?.card as Card;
    stuckBox.appendChild(bnRow(sItem.pr, sItem.issue, sItem.title, humanize(sItem.ageMs) + ' idle', 'is-warn', sItem.lane, card));
  });
  if (stuck.length > 8) {
    const more = document.createElement('p');
    more.className = 'bnMore';
    more.textContent = '+' + (stuck.length - 8) + ' more stuck';
    stuckBox.appendChild(more);
  }

  const errs = errorCards(pairs.filter((p) => p.lane !== 'merged_recent' && isMachinePipelineCard(p.card, p.lane, f.machineAuthors)));
  const errBox = document.getElementById('bn-err-list') as HTMLElement;
  errBox.innerHTML = '';
  if (!errs.length) bnEmpty(errBox, 'No failing checks right now.');
  errs.slice(0, 8).forEach((e) => {
    const card = pairs.find((p) => (p.card.pr ?? p.card.issue) === (e.pr ?? e.issue) && p.lane === e.lane)?.card as Card;
    errBox.appendChild(bnRow(e.pr, e.issue, e.title, e.verdict, 'is-bad', e.lane, card));
  });

  const done = deliveredToday(pairs.map((p) => p.card), now);
  const doneBox = document.getElementById('bn-done-list') as HTMLElement;
  doneBox.innerHTML = '';
  if (!done.length) bnEmpty(doneBox, 'Nothing merged today (UTC) yet.');
  const head = document.createElement('p');
  head.className = 'bnBig';
  head.textContent = String(done.length) + ' delivered';
  doneBox.appendChild(head);
  done.slice(0, 8).forEach((d) => {
    const card = pairs.map((p) => p.card).find((c) => (c.pr ?? c.issue) === (d.pr ?? d.issue)) as Card;
    doneBox.appendChild(bnRow(d.pr, d.issue, d.title, d.leadMs != null ? 'lead ' + humanize(d.leadMs) : '—', 'is-good', 'merged_recent', card));
  });

  const flow = document.getElementById('bn-flow') as HTMLElement;
  flow.innerHTML = '';
  const ag = flowAverages(pairs.map((p) => p.card), now);
  if (!ag.length) bnEmpty(flow, 'No phase history in this snapshot yet.');
  const maxAvg = Math.max(1, ...ag.map((a) => a.avgMs));
  ag.forEach((a) => {
    const row = document.createElement('div');
    row.className = 'bnFlow';
    const top = document.createElement('div');
    top.className = 'bnFlow__row';
    const label = document.createElement('span');
    label.className = 'bnFlow__label';
    label.textContent = a.state + (a.visits > 1 ? ' ×' + a.visits : '');
    const avg = document.createElement('span');
    avg.className = 'bnFlow__avg';
    avg.textContent = 'avg ' + humanize(a.avgMs);
    top.appendChild(label); top.appendChild(avg);
    const bar = document.createElement('div');
    bar.className = 'tkFlow__bar';
    const fill = document.createElement('span');
    fill.className = 'hue--' + (timelineHue(a.state).replace('hue--', ''));
    fill.style.width = Math.max(4, Math.round((a.avgMs / maxAvg) * 100)) + '%';
    bar.appendChild(fill);
    row.appendChild(top); row.appendChild(bar);
    flow.appendChild(row);
  });
}

/* ---------------- cross-repository analytics modal ---------------- */

const anBtn = document.getElementById('analytics-btn') as HTMLButtonElement | null;
let anSeq = 0;

type RepoBundle = {
  factory: (typeof factories)[number];
  snap: Snapshot | null;
  tokensMap: Record<string, TokenRow[]> | null;
  archive: ArchiveState | null;
  overview: RepoOverviewStats;
  pricing: PricingTable | null;
};

let anWindowDays: number | null = 30;
const analyticsArchiveCache: Record<string, ArchiveState> = {};

// per-repo data/model-pricing.json (repo root, default branch — the ONE home
// the SM tick reads too). A usable table caches for the session; a NULL
// (404 / network hiccup / malformed) expires with the same TTL as the
// archive cache — a transient failure must not pin the repo tokens-only
// for the whole session, the next analytics open retries it.
const pricingTables: Record<string, { table: PricingTable | null; at: number }> = {};

async function fetchPricing(repo: string): Promise<PricingTable | null> {
  if (!repo) return null;
  const hit = pricingTables[repo];
  if (hit && (hit.table || Date.now() - hit.at < ARCHIVE_TTL_MS)) return hit.table;
  const parsed = await fetchJson(`https://raw.githubusercontent.com/${repo}/HEAD/data/model-pricing.json`)
    .then((d) => parseModelPricing(d))
    .catch(() => null);
  pricingTables[repo] = { table: parsed ?? null, at: Date.now() };
  return pricingTables[repo].table;
}

// EXPERIMENTAL subscriptions view — vendor tier config committed to THIS
// repo (data/vendor-subscriptions.json, project-specific vendor data with
// source_url + as_of + estimated flags riding alongside every number).
// Fetched relative like the other repo assets. Same TTL pattern as
// fetchPricing: a usable config caches for the session, but a NULL
// (404 / network hiccup / malformed) expires with ARCHIVE_TTL_MS — a
// transient failure must not pin the expander disabled for the whole
// session, the next analytics open retries it. Honesty rule unchanged:
// a failed fetch disables the view, never invented tiers.
let vendorTiersCache: { config: PlanFitConfig | null; at: number } | undefined;

async function fetchVendorTiers(): Promise<PlanFitConfig | null> {
  const hit = vendorTiersCache;
  if (hit && (hit.config || Date.now() - hit.at < ARCHIVE_TTL_MS)) return hit.config;
  const parsed = await fetchJson('./data/vendor-subscriptions.json')
    .then((d) => planFit.parseVendorTiers(d))
    .catch(() => null);
  vendorTiersCache = { config: parsed, at: Date.now() };
  return vendorTiersCache.config;
}

function anWindowLabel(days: number | null): string {
  if (days == null) return 'all-time';
  if (days === 1) return '24h';
  return days + 'd';
}

async function fetchFactoryBundle(idx: number, nowMs: number, windowDays: number | null = anWindowDays): Promise<RepoBundle> {
  const f = factories[idx];
  const snap = await loadFactory(idx).catch(() => null);
  const repo = snap?.repo ?? '';
  let tMap = tokensStreams[f.id] ?? null;
  if (!tMap && repo) {
    tMap = await fetchJson(`https://raw.githubusercontent.com/${repo}/factory-data/data/${f.tokensAsset}`)
      .then((d) => {
        const m = d as Record<string, TokenRow[]>;
        tokensStreams[f.id] = m;
        return m;
      })
      .catch(() => null);
  }
  const cacheKey = f.id + ':' + (windowDays != null && windowDays <= 30 ? '30' : 'all');
  let arch: ArchiveState | null = analyticsArchiveCache[cacheKey] ?? null;
  if ((!arch || Date.now() - arch.at >= ARCHIVE_TTL_MS) && repo) {
    const sinceClause = windowDays != null && windowDays <= 30
      ? ` merged:>${new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}`
      : '';
    const q = 'https://api.github.com/search/issues?q=' + encodeURIComponent(
      `repo:${repo} is:pr is:merged ${qualifyAll('author', f.machineAuthors)}${sinceClause}`) + '&per_page=100';
    const parsed = await fetchJson(q).then((j) => mergedArchiveFromSearch(j, 100)).catch(() => null);
    arch = parsed
      ? { total: parsed.total, items: parsed.items, at: Date.now() }
      : { total: null, items: null, at: Date.now() };
    analyticsArchiveCache[cacheKey] = arch;
  }
  const mergedCards = snap?.lanes?.merged_recent ?? [];
  const pricing = await fetchPricing(repo);
  const overview = computeRepoOverview(tMap, arch?.items ?? null, mergedCards, nowMs, windowDays, pricing);
  return { factory: f, snap, tokensMap: tMap, archive: arch, overview, pricing };
}

function anChip(k: string, v: string, tip?: string): HTMLElement {
  const chip = document.createElement('div');
  chip.className = 'laneAvg__chip';
  if (tip) chip.title = tip;
  const kk = document.createElement('span');
  kk.className = 'laneAvg__k';
  kk.textContent = k;
  const vv = document.createElement('span');
  vv.className = 'laneAvg__v';
  vv.textContent = v;
  chip.appendChild(kk);
  chip.appendChild(vv);
  return chip;
}

function anKpi(k: string, v: string, sub?: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'anKpi';
  const kk = document.createElement('span');
  kk.className = 'anKpi__k';
  kk.textContent = k;
  const vv = document.createElement('span');
  vv.className = 'anKpi__v';
  vv.textContent = v;
  box.appendChild(kk);
  box.appendChild(vv);
  if (sub) {
    const ss = document.createElement('span');
    ss.className = 'anKpi__s';
    ss.textContent = sub;
    box.appendChild(ss);
  }
  return box;
}

async function openAnalytics() {
  const seq = ++anSeq;
  (document.getElementById('lane-view') as HTMLElement).hidden = true;
  (document.getElementById('ticket-view') as HTMLElement).hidden = true;
  (document.getElementById('bottleneck-view') as HTMLElement).hidden = true;
  const anView = document.getElementById('analytics-view') as HTMLElement | null;
  if (!anView) return;
  anView.hidden = false;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  (modal.querySelector('.phaseModal__close') as HTMLElement | null)?.focus();

  const summaryEl = document.getElementById('an-summary') as HTMLElement;
  const globalBox = document.getElementById('an-global') as HTMLElement;
  const tokChart = document.getElementById('an-tokens-chart') as HTMLElement;
  const leadChart = document.getElementById('an-lead-chart') as HTMLElement;
  const reposBox = document.getElementById('an-repos') as HTMLElement;
  const tokLabel = document.getElementById('an-tokens-label');
  const leadLabel = document.getElementById('an-lead-label');
  const reposLabel = document.getElementById('an-repos-label');

  const winLabel = anWindowLabel(anWindowDays);
  if (tokLabel) tokLabel.textContent = 'Token spend & leg breakdown · pay-as-you-go $ · by repository (' + winLabel + ')';
  if (leadLabel) leadLabel.textContent = 'PR lead time (median · average · P90 · range) · ' + winLabel;
  if (reposLabel) reposLabel.textContent = 'Repository cards · throughput, sparkline & per-leg tokens (' + winLabel + ')';

  summaryEl.textContent = 'Loading token streams and ' + winLabel + ' merged PR history across ' + factories.length + ' repositories…';
  globalBox.innerHTML = '';
  tokChart.innerHTML = '';
  leadChart.innerHTML = '';
  reposBox.innerHTML = '';

  const nowMs = Date.now();
  const [bundles, subCfg] = await Promise.all([
    Promise.all(factories.map((_, idx) => fetchFactoryBundle(idx, nowMs, anWindowDays))),
    fetchVendorTiers(),
  ]);
  if (seq !== anSeq || modal.hidden || anView.hidden) return;

  const grandTotalTokens = bundles.reduce((s, b) => s + b.overview.totalTokens, 0);
  const grandRead = bundles.reduce((s, b) => s + (b.overview.tokens?.read ?? 0), 0);
  const grandWrite = bundles.reduce((s, b) => s + (b.overview.tokens?.write ?? 0), 0);
  const grandLegs = bundles.reduce((s, b) => s + (b.overview.tokens?.legs ?? 0), 0);
  const grandMerged = bundles.reduce((s, b) => s + b.overview.merged30d, 0);
  // pay-as-you-go Σ$ across the repos that HAVE pricing — repos without a
  // table stay tokens-only and never invent a price (same window as the
  // token sums above)
  const costBundles = bundles.filter((b) => b.overview.costUsd != null);
  const grandCostUsd = costBundles.length ? costBundles.reduce((s, b) => s + (b.overview.costUsd ?? 0), 0) : null;
  const grandPricedLegs = costBundles.reduce((s, b) => s + b.overview.pricedLegs, 0);
  const allMedians = bundles.map((b) => b.overview.medianLeadMs).filter((v): v is number => v != null && v > 0);
  const overallMedLead = allMedians.length ? medianMs(allMedians) : null;

  summaryEl.textContent =
    factories.length + ' repositories · ' + fmtTokens(grandTotalTokens) + ' total tokens across ' + grandLegs + ' agent legs · ' +
    grandMerged + ' PRs merged (' + winLabel + ')' +
    (grandCostUsd != null ? ' · Σ' + fmtUsd(grandCostUsd) + ' pay-as-you-go' : '');

  globalBox.appendChild(anChip('total tokens (' + winLabel + ')', fmtTokens(grandTotalTokens), 'Read + Write across published agents-tokens.json streams in window'));
  globalBox.appendChild(anChip('read / write', 'R ' + fmtTokens(grandRead) + ' · W ' + fmtTokens(grandWrite), 'Read = prompt + cacheRead, Write = completion'));
  globalBox.appendChild(anChip('Σ$ pay-as-you-go (' + winLabel + ')', grandCostUsd != null ? fmtUsd(grandCostUsd) : '—',
    'list prices × tokens · cacheRead priced per model-pricing.json' +
    (grandPricedLegs ? ' — ' + grandPricedLegs + ' priced legs' : '') +
    '; repos without a pricing table stay tokens-only'));
  globalBox.appendChild(anChip('agent legs (' + winLabel + ')', String(grandLegs), 'Total dev / review / rework leg executions recorded in window'));
  globalBox.appendChild(anChip('merged (' + winLabel + ')', grandMerged + ' PRs', 'Merged machine PRs in window across all repositories'));
  globalBox.appendChild(anChip('median PR lead', overallMedLead != null ? humanize(overallMedLead) : '—', 'Median actual PR lead time (created → merged)'));

  // 1. Token spend & leg breakdown chart
  const maxRepoTok = Math.max(1, ...bundles.map((b) => b.overview.totalTokens));
  bundles.forEach((b) => {
    const ov = b.overview;
    const row = document.createElement('div');
    row.className = 'anBarRow';
    const top = document.createElement('div');
    top.className = 'anBarRow__top';
    const name = document.createElement('span');
    name.className = 'anBarRow__name';
    const dot = document.createElement('span');
    dot.className = 'board__selectDot';
    dot.style.background = b.factory.accent;
    name.appendChild(dot);
    const nameTxt = document.createElement('span');
    nameTxt.textContent = b.factory.name;
    name.appendChild(nameTxt);

    const meta = document.createElement('span');
    meta.className = 'anBarRow__meta';
    meta.textContent = ov.tokens
      ? 'R ' + fmtTokens(ov.tokens.read) + ' · W ' + fmtTokens(ov.tokens.write) +
        ' · ' + ov.tokens.legs + ' legs' +
        (ov.costUsd != null && ov.pricedLegs < ov.tokens.legs ? ' · priced ' + ov.pricedLegs + '/' + ov.tokens.legs + ' legs' : '') +
        (ov.medianTokensPerPr != null ? ' · med/item ' + fmtTokens(Math.round(ov.medianTokensPerPr)) : '') +
        (ov.avgTokensPerPr != null ? ' · avg/item ' + fmtTokens(Math.round(ov.avgTokensPerPr)) : '')
      : 'No token stream published yet';

    const right = document.createElement('span');
    right.className = 'anBarRow__right';
    right.textContent = ov.totalTokens
      ? fmtTokens(ov.totalTokens) + (ov.costUsd != null ? ' · ' + fmtUsd(ov.costUsd) : '')
      : '—';

    top.appendChild(name);
    top.appendChild(meta);
    top.appendChild(right);
    row.appendChild(top);

    const stack = document.createElement('div');
    stack.className = 'anStack';
    stack.style.width = ov.totalTokens ? Math.max(6, Math.round((ov.totalTokens / maxRepoTok) * 100)) + '%' : '100%';
    ov.byLeg.forEach((lg) => {
      const seg = document.createElement('span');
      seg.className = 'anStack__seg hue--' + lg.leg;
      seg.style.flexGrow = String(Math.max(1, Math.round(lg.total / 1000)));
      seg.title = lg.leg + ': ' + fmtTokens(lg.total) + ' (' + lg.legs + ' legs · R ' + fmtTokens(lg.read) + ' / W ' + fmtTokens(lg.write) + ')';
      stack.appendChild(seg);
    });
    row.appendChild(stack);

    if (ov.byLeg.length) {
      const legLine = document.createElement('div');
      legLine.className = 'anLegend';
      ov.byLeg.forEach((lg) => {
        const item = document.createElement('span');
        item.className = 'anLegend__item';
        const d = document.createElement('span');
        d.className = 'anLegend__dot hue--' + lg.leg;
        const txt = document.createElement('span');
        const pct = ov.totalTokens ? Math.round((lg.total / ov.totalTokens) * 100) : 0;
        txt.textContent = lg.leg + ' ' + fmtTokens(lg.total) +
          (lg.costUsd != null ? ' · ' + fmtUsd(lg.costUsd) : '') +
          ' (' + pct + '% · ×' + lg.legs + ')';
        item.appendChild(d);
        item.appendChild(txt);
        legLine.appendChild(item);
      });
      row.appendChild(legLine);
    }
    tokChart.appendChild(row);
  });

  // 2. PR lead time comparison chart (median, average, P90, min..max)
  const maxLead = Math.max(
    1,
    ...bundles.flatMap((b) => [b.overview.medianLeadMs ?? 0, b.overview.avgLeadMs ?? 0, b.overview.p90LeadMs ?? 0]),
  );
  bundles.forEach((b) => {
    const ov = b.overview;
    const row = document.createElement('div');
    row.className = 'anBarRow';
    const top = document.createElement('div');
    top.className = 'anBarRow__top';
    const name = document.createElement('span');
    name.className = 'anBarRow__name';
    const dot = document.createElement('span');
    dot.className = 'board__selectDot';
    dot.style.background = b.factory.accent;
    name.appendChild(dot);
    const nameTxt = document.createElement('span');
    nameTxt.textContent = b.factory.name;
    name.appendChild(nameTxt);

    const meta = document.createElement('span');
    meta.className = 'anBarRow__meta';
    meta.textContent = ov.merged30d
      ? ov.merged30d + ' PRs (' + winLabel + ') · ' + ov.perDay30d.toFixed(1) + '/day' +
        (ov.minLeadMs != null && ov.maxLeadMs != null ? ' · range ' + humanize(ov.minLeadMs) + ' → ' + humanize(ov.maxLeadMs) : '')
      : 'No merged PRs with timestamps in ' + winLabel + ' window';

    const right = document.createElement('span');
    right.className = 'anBarRow__right';
    right.textContent = ov.medianLeadMs != null ? 'med ' + humanize(ov.medianLeadMs) : '—';

    top.appendChild(name);
    top.appendChild(meta);
    top.appendChild(right);
    row.appendChild(top);

    const bars = document.createElement('div');
    bars.className = 'anLeadBars';
    const lines: [string, number | null, string][] = [
      ['Median', ov.medianLeadMs, 'is-med'],
      ['Average', ov.avgLeadMs, 'is-avg'],
      ['P90', ov.p90LeadMs, 'is-p90'],
    ];
    lines.forEach(([lbl, val, cls]) => {
      const line = document.createElement('div');
      line.className = 'anLeadLine';
      const lEl = document.createElement('span');
      lEl.className = 'anLeadLine__lbl';
      lEl.textContent = lbl;
      const track = document.createElement('div');
      track.className = 'anLeadLine__track';
      const fill = document.createElement('span');
      fill.className = 'anLeadLine__fill ' + cls;
      fill.style.width = val != null && val > 0 ? Math.max(3, Math.round((val / maxLead) * 100)) + '%' : '0%';
      track.appendChild(fill);
      const vEl = document.createElement('span');
      vEl.className = 'anLeadLine__val';
      vEl.textContent = val != null ? humanize(val) : '—';
      line.appendChild(lEl);
      line.appendChild(track);
      line.appendChild(vEl);
      bars.appendChild(line);
    });
    row.appendChild(bars);
    leadChart.appendChild(row);
  });

  // 3. Repository detail cards with sparkline + KPI grid
  bundles.forEach((b) => {
    const ov = b.overview;
    const card = document.createElement('div');
    card.className = 'anCard';

    const head = document.createElement('div');
    head.className = 'anCard__head';
    const dot = document.createElement('span');
    dot.className = 'board__selectDot';
    dot.style.background = b.factory.accent;
    const title = document.createElement('h3');
    title.className = 'anCard__title';
    title.textContent = b.factory.name;
    const sub = document.createElement('span');
    sub.className = 'anCard__sub';
    sub.textContent = ov.merged30d + ' merged · ' + winLabel;
    head.appendChild(dot);
    head.appendChild(title);
    head.appendChild(sub);
    card.appendChild(head);

    const kpis = document.createElement('div');
    kpis.className = 'anCard__kpis';
    kpis.appendChild(anKpi('Total Tokens', ov.totalTokens ? fmtTokens(ov.totalTokens) : '—', ov.tokens ? 'R ' + fmtTokens(ov.tokens.read) + ' / W ' + fmtTokens(ov.tokens.write) : 'no stream'));
    kpis.appendChild(anKpi('Σ$ Pay-as-you-go', ov.costUsd != null ? fmtUsd(ov.costUsd) : '—',
      ov.costUsd != null
        ? (ov.tokens && ov.pricedLegs < ov.tokens.legs ? 'priced ' + ov.pricedLegs + '/' + ov.tokens.legs + ' legs' : 'all ' + ov.pricedLegs + ' legs priced') + ' · list prices × tokens'
        : 'tokens-only — no priced legs in window'));
    kpis.appendChild(anKpi('Tokens / Item', ov.medianTokensPerPr != null ? fmtTokens(Math.round(ov.medianTokensPerPr)) + ' med' : '—', ov.avgTokensPerPr != null ? 'avg ' + fmtTokens(Math.round(ov.avgTokensPerPr)) + ' (' + ov.prItemsCount + ' items)' : '—'));
    kpis.appendChild(anKpi('PR Lead (Med)', ov.medianLeadMs != null ? humanize(ov.medianLeadMs) : '—', ov.avgLeadMs != null ? 'avg ' + humanize(ov.avgLeadMs) : '—'));
    kpis.appendChild(anKpi('PR Lead (P90)', ov.p90LeadMs != null ? humanize(ov.p90LeadMs) : '—', ov.minLeadMs != null && ov.maxLeadMs != null ? humanize(ov.minLeadMs) + ' .. ' + humanize(ov.maxLeadMs) : '—'));
    card.appendChild(kpis);

    const maxD = Math.max(1, ...ov.dailyMerges.map((d) => d.n));
    const sparkWrap = document.createElement('div');
    const spark = document.createElement('div');
    spark.className = 'arcSpark';
    spark.style.minWidth = '0';
    spark.style.height = '38px';
    ov.dailyMerges.forEach((d) => {
      const bar = document.createElement('span');
      bar.className = 'arcSpark__bar';
      bar.style.height = d.n ? Math.max(10, Math.round((d.n / maxD) * 100)) + '%' : '2px';
      bar.title = d.date + ' · ' + d.n + ' merge' + (d.n === 1 ? '' : 's');
      spark.appendChild(bar);
    });
    const axis = document.createElement('div');
    axis.className = 'arcSpark__axis';
    axis.innerHTML = '<span>' + ov.dailyMerges[0].date + '</span><span>' + ov.perDay30d.toFixed(1) + ' PRs/day</span><span>' + ov.dailyMerges[ov.dailyMerges.length - 1].date + '</span>';
    sparkWrap.appendChild(spark);
    sparkWrap.appendChild(axis);
    card.appendChild(sparkWrap);

    reposBox.appendChild(card);
  });

  // 4. EXPERIMENTAL — subscriptions (collapsed dashed expander; expanded =
  // the real plan-fit view). Repos whose models carry no vendor scope stay
  // silent — no invented coverage, same honesty rule as the paygo $.
  const subBody = document.getElementById('an-sub-body') as HTMLElement | null;
  if (subBody) renderSubFit(subBody, bundles, subCfg, nowMs, anWindowDays, winLabel);
}

/* ---------------- EXPERIMENTAL subscriptions view (plan fit) ---------------- */
/* Math lives in planFit.js (ported from audit/fa-reporting-data/plan_fit.py);
 * this is presentation only. Every number keeps its est/experimental marker. */

function subFmtInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n > 0 && n < 1) return '<1';
  return Math.round(n).toLocaleString('en-US');
}

function subFmtTs(ms: number | null): string {
  return ms != null ? new Date(ms).toISOString().slice(0, 16) + 'Z' : '—';
}

/** The "*" estimated marker — every derived-from-estimate number carries it. */
function subEstMark(title: string): HTMLElement {
  const s = document.createElement('span');
  s.className = 'anSubFit__est';
  s.textContent = '*';
  s.title = title;
  return s;
}

function subEstTitle(t: PlanFitTierVerdict): string {
  const fields = Object.keys(t.estimatedFields)
    .filter((k) => k.indexOf('cap') !== -1)
    .map((k) => k + ': ' + t.estimatedFields[k])
    .join(' | ');
  return fields || 'cap estimated — vendor publishes no number';
}

function subVerdictText(t: PlanFitTierVerdict): string {
  let v = t.soloFits ? 'solo fits' : 'needs k=' + t.k + ' parallel subs (' + t.binding + ')';
  if (!t.soloFits && t.breachedWindows > 0) {
    v += ' · solo throttles in ' + t.breachedWindows + ' fixed 5h window' + (t.breachedWindows === 1 ? '' : 's');
    if (t.breachedWeeks > 0) v += ' + ' + t.breachedWeeks + ' breached week' + (t.breachedWeeks === 1 ? '' : 's');
  }
  if (t.capsEstimated) v += ' · CAPS ESTIMATED (unpublished)';
  if (t.vendor === 'moonshot' && t.monthlyCap == null) v += ' · monthly pool undisclosed — monthly fit unverifiable';
  return v;
}

function subPoolLine(pool: PlanFitPool, winLabel: string): string {
  const unit = pool.unit === 'requests' ? 'req' : 'cr';
  return pool.vendor + ' — unit: ' + pool.unit +
    ' · Σ ' + subFmtInt(pool.total) + ' ' + unit + ' in ' + winLabel +
    ' · sliding-5h peak ' + subFmtInt(pool.slidingPeak5h) + ' ' + unit +
    ' @ ' + subFmtTs(pool.slidingPeakStartTs) +
    ' · peak week ' + (pool.peakWeekName ?? '—') + ': ' + subFmtInt(pool.peakWeek) + ' ' + unit;
}

function subFitTable(pool: PlanFitPool): HTMLElement {
  const table = document.createElement('table');
  table.className = 'anSubFit__table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  ['tier', '$/mo', 'cap/5h', 'cap/week', 'solo fits?', 'naive k', 'FEFO k', 'cover $/mo', 'verdict (EXPERIMENTAL)']
    .forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      th.scope = 'col';
      hr.appendChild(th);
    });
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const t of pool.tiers) {
    const tr = document.createElement('tr');
    const fefoTxt = t.fefo.k != null
      ? String(t.fefo.k)
      : 'unresolved (' + t.fefo.overCapRows + ' over-cap legs)';
    const cells: [string, boolean?][] = [
      [t.vendor + ' ' + t.plan + ' ' + t.name, t.capsEstimated],
      [fmtUsd(t.monthlyPrice)],
      [t.per5hCap != null ? subFmtInt(t.per5hCap) : '—', t.capsEstimated && t.per5hCap != null],
      [t.weeklyCap != null ? subFmtInt(t.weeklyCap) : '—', t.capsEstimated && t.weeklyCap != null],
      [t.soloFits ? 'yes' : 'no'],
      [String(t.k)],
      [fefoTxt, t.capsEstimated && t.fefo.k != null],
      [fmtUsd(t.coverUsd) + '/mo', t.capsEstimated],
      [subVerdictText(t)],
    ];
    for (const [txt, est] of cells) {
      const td = document.createElement('td');
      td.textContent = txt;
      if (est) td.appendChild(subEstMark(subEstTitle(t)));
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

/** The compact per-vendor cover line: ONLY the best (cheapest covering)
 * tier, naive k (lower bound) -> FEFO k (factory-realistic drain) -> why. */
function subBestBlock(pool: PlanFitPool, part: PlanFitComboPart, paygoRunRate: number | null, leversOn: boolean): HTMLElement {
  const box = document.createElement('div');
  box.className = 'anSubFit__best';

  const head = document.createElement('p');
  head.className = 'anSubFit__bestHead';
  head.textContent = 'Best cover: ' + part.tier + ' — ' + fmtUsd(part.price) + '/mo';
  box.appendChild(head);

  const tier = pool.tiers.find((t) => t.plan + ' ' + t.name === part.tier);
  const step = document.createElement('p');
  step.className = 'anSubFit__steps';
  // money next to EVERY k: naive bound price -> FEFO cover price -> the
  // paygo anchor (the same 30d run-rate the TCO line uses)
  const naiveUsd = part.naiveK * part.price;
  let line = 'naive k=' + part.naiveK + ' → ' + fmtUsd(naiveUsd) + '/mo';
  if (part.fitted === 'fefo') {
    line += ' · FEFO k=' + part.k + ' → ' + fmtUsd(part.costUsd) + '/mo';
  } else {
    line += ' · FEFO infeasible (' + (tier && tier.fefo.overCapRows ? tier.fefo.overCapRows : 0) + ' over-cap legs)';
  }
  line += ' · paygo now' + (paygoRunRate != null ? ' ≈ ' + fmtUsd(paygoRunRate) + '/30d' : ' $ unavailable (no pricing table)');
  if (leversOn) {
    step.appendChild(subEstMark('promo-adjusted figures (EST) — documented vendor promos, boundary semantics approximated'));
  }
  step.appendChild(document.createTextNode(line));
  box.appendChild(step);
  if (part.fitted === 'fefo') {
    const why = document.createElement('p');
    why.className = 'anSubFit__why';
    if (part.k > 1 && part.fefo.breachesAtLowerK != null) {
      why.textContent = 'FEFO: at k=' + (part.k - 1) + ' the drain breaches ' + part.fefo.breachesAtLowerK +
        '× (first @ ' + part.fefo.firstBreachAtLowerTs + ') — the extra account is real; ' +
        'all ' + part.k + ' accounts first in use together @ ' + part.fefo.fullActivationTs;
    } else {
      why.textContent = 'FEFO: a single account covers the window (zero breaches; drain @ ' +
        part.fefo.fullActivationTs + ')';
    }
    box.appendChild(why);
  } else if (tier && tier.fefo.overCapRows) {
    const capTxt = tier.per5hCap != null ? subFmtInt(tier.per5hCap) + ' ' + (pool.unit === 'requests' ? 'req' : 'cr') : 'per-5h';
    const why = document.createElement('p');
    why.className = 'anSubFit__why';
    why.textContent = 'FEFO cannot drain this tier: ' + tier.fefo.overCapRows + ' legs exceed the ' + capTxt +
      ' 5h cap (max single leg ' + subFmtInt(tier.fefo.maxSingleRow) + ') — legs cannot be split mid-window.';
    box.appendChild(why);
  }
  return box;
}

function subRepoBlock(b: RepoBundle, fit: ReturnType<typeof planFit.planFit>, rows: TokenRow[], windowDays: number | null, winLabel: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'anSubFit__repo';

  const head = document.createElement('div');
  head.className = 'anSubFit__repoHead';
  const dot = document.createElement('span');
  dot.className = 'board__selectDot';
  dot.style.background = b.factory.accent;
  const name = document.createElement('span');
  name.className = 'anSubFit__repoName';
  name.textContent = b.factory.name;
  const paygoUsd = b.overview.costUsd;
  const days = windowDays ?? planFit.spanDays(rows);
  const paygoRunRate = paygoUsd != null && days ? (paygoUsd * 30) / days : null;
  const leversOn = fit.cheapestCombo.levers.offpeak || fit.cheapestCombo.levers.flash;
  const tag = document.createElement('span');
  tag.className = 'anSubFit__repoTag';
  const leverTags = [
    fit.cheapestCombo.levers.offpeak ? 'off-peak' : null,
    fit.cheapestCombo.levers.flash ? 'flash' : null,
  ].filter(Boolean);
  tag.textContent = 'EXPERIMENTAL plan fit · ' + winLabel + (leversOn ? ' · EST levers: ' + leverTags.join(' + ') : '');
  head.appendChild(dot);
  head.appendChild(name);
  head.appendChild(tag);
  box.appendChild(head);

  for (const pool of fit.pools) {
    const line = document.createElement('p');
    line.className = 'anSubFit__demand';
    line.textContent = subPoolLine(pool, winLabel);
    box.appendChild(line);
    const part = fit.cheapestCombo.parts.find((p) => p.vendor === pool.vendor);
    if (part) box.appendChild(subBestBlock(pool, part, paygoRunRate, leversOn));
    // full tier table stays available but collapsed — the compact view is
    // the best tier only
    const det = document.createElement('details');
    det.className = 'anSubFit__all';
    const sum = document.createElement('summary');
    sum.textContent = 'all tiers (naive + FEFO per tier)';
    det.appendChild(sum);
    det.appendChild(subFitTable(pool));
    box.appendChild(det);
  }

  // One TCO line per repo: the paygo $ re-uses the rowCost math ALREADY on
  // the overview (no second pricing pass); the cover is computed from the
  // FEFO k (factory-realistic), falling back to the naive bound when FEFO
  // cannot resolve.
  const cover = fit.cheapestCombo;
  const partsLabel = cover.parts
    .map((p) => p.k + '× ' + p.tier + ' (' + fmtUsd(p.costUsd) + '/mo' +
      (p.estimated ? ' *' : '') + (p.fitted === 'fefo' ? ' · FEFO' : ' · lower bound') + ')')
    .join(' + ');
  const runRate = paygoRunRate;
  const ratio = runRate ? cover.totalUsd / runRate : null;
  const tco = document.createElement('p');
  tco.className = 'anSubFit__tco';
  // ONE highlight state: the FEFO cover is cheaper than the paygo anchor
  // for the period — soft green, nothing loud; flips with filter/levers
  const cheaper = runRate != null && cover.totalUsd < runRate;
  if (cheaper) tco.classList.add('is-cheaper');
  tco.textContent = 'TCO (experimental): pay-as-you-go ' +
    (paygoUsd != null ? fmtUsd(paygoUsd) + ' for ' + winLabel + (runRate != null ? ' ≈ ' + fmtUsd(runRate) + '/30d run-rate' : '')
      : 'unavailable for this repo (no pricing table)') +
    ' vs FEFO cover ' + partsLabel + ' = ' + fmtUsd(cover.totalUsd) + '/mo' +
    (ratio != null ? ' — ' + ratio.toFixed(2) + '× the paygo run-rate' : '') +
    ' (a subscription is a ceiling, not a meter).';
  if (cheaper) {
    const tag = document.createElement('span');
    tag.className = 'anSubFit__tag';
    tag.textContent = 'cheaper than pay-go';
    tco.appendChild(tag);
  }
  box.appendChild(tco);
  return box;
}

// EST promo levers — independent, off by default (standard multipliers =
// conservative ceilings); toggling re-renders the whole view.
let subLeverOffpeak = false;
let subLeverFlash = false;
const SUB_LEVER_LABELS = {
  offpeak: 'off-peak −50% (outside Mon-Fri 06:00-10:00 UTC)',
  flash: 'flash half-rate (limited-time)',
};
let subFitLast: { body: HTMLElement; bundles: RepoBundle[]; cfg: PlanFitConfig; nowMs: number; windowDays: number | null; winLabel: string } | null = null;

function renderSubFit(
  body: HTMLElement,
  bundles: RepoBundle[],
  cfg: PlanFitConfig | null,
  nowMs: number,
  windowDays: number | null,
  winLabel: string,
): void {
  body.hidden = false;
  body.innerHTML = '';
  if (cfg) subFitLast = { body, bundles, cfg, nowMs, windowDays, winLabel };

  const head = document.createElement('p');
  head.className = 'anSubFit__note';
  head.textContent = 'EXPERIMENTAL — subscription plan fit from published vendor quota rules, computed on the same in-window tokens as the pay-as-you-go $ above (' + winLabel + '). Not a bill; every figure below is an estimate. Cover = FEFO drain (accounts consumed first-in-first-out, overflow to the next) — the naive k stays as the lower bound.';
  body.appendChild(head);

  if (!cfg) {
    const p = document.createElement('p');
    p.className = 'anSubFit__empty';
    p.textContent = 'Vendor tier config unavailable (data/vendor-subscriptions.json missing or malformed) — the subscriptions view stays disabled rather than inventing tiers.';
    body.appendChild(p);
    return;
  }

  // EST levers: two independent documented-promo switches; OFF (default) =
  // standard multipliers = conservative bound; combinable (stacking).
  const toggles = document.createElement('div');
  toggles.className = 'anSubFit__toggles';
  ([['offpeak', subLeverOffpeak], ['flash', subLeverFlash]] as [string, boolean][]).forEach(([key, checked]) => {
    const toggle = document.createElement('label');
    toggle.className = 'anSubFit__toggle';
    // real checkbox under the hood (keyboard: space toggles; the label is
    // the whole-row click target), the track is its styled sibling
    const cbx = document.createElement('input');
    cbx.type = 'checkbox';
    cbx.className = 'anSubFit__switch';
    cbx.checked = checked;
    cbx.setAttribute('aria-label', SUB_LEVER_LABELS[key as 'offpeak' | 'flash'] + ' (EST)');
    cbx.addEventListener('change', () => {
      if (key === 'offpeak') subLeverOffpeak = cbx.checked; else subLeverFlash = cbx.checked;
      if (subFitLast) renderSubFit(subFitLast.body, subFitLast.bundles, subFitLast.cfg, subFitLast.nowMs, subFitLast.windowDays, subFitLast.winLabel);
    });
    const track = document.createElement('span');
    track.className = 'anSubFit__track';
    track.setAttribute('aria-hidden', 'true');
    const knob = document.createElement('span');
    knob.className = 'anSubFit__knob';
    track.appendChild(knob);
    const toggleTxt = document.createElement('span');
    toggleTxt.className = 'anSubFit__toggleTxt';
    toggleTxt.textContent = SUB_LEVER_LABELS[key as 'offpeak' | 'flash'] + ' (EST)';
    toggle.appendChild(cbx);
    toggle.appendChild(track);
    toggle.appendChild(toggleTxt);
    toggles.appendChild(toggle);
  });
  body.appendChild(toggles);

  const cutoffMs = windowDays != null && windowDays > 0 ? nowMs - windowDays * 86400000 : null;
  let rendered = 0;
  for (const b of bundles) {
    const rows = planFit.filterRowsByCutoff(
      Object.values(b.tokensMap ?? {}).flatMap((r) => (Array.isArray(r) ? r : [])),
      cutoffMs,
    ) as TokenRow[];
    if (!rows.length) continue;
    const fit = planFit.planFit(rows, cfg, undefined, { offpeak: subLeverOffpeak, flash: subLeverFlash });
    if (!fit.pools.length) continue;
    rendered += 1;
    body.appendChild(subRepoBlock(b, fit, rows, windowDays, winLabel));
  }
  if (!rendered) {
    const p = document.createElement('p');
    p.className = 'anSubFit__empty';
    p.textContent = 'No repository draws on a subscription-covered vendor pool (z.ai glm-* / Kimi Code kimi-*) in this period — nothing to fit, everything stays tokens-only.';
    body.appendChild(p);
  }

  const foot = document.createElement('p');
  foot.className = 'anSubFit__foot';
  foot.textContent = '* estimated input — vendor publishes no cap (conservative low end of the removed legacy range; Kimi monthly pool undisclosed, not enforced). Sliding-5h peaks approximate the vendors\' rolling 5h clocks (window-alignment ±5h); ' +
    (subLeverOffpeak || subLeverFlash
      ? 'EST levers ON: ' + [subLeverFlash ? 'flash half-rate coefficients (until 2026-12-24)' : null, subLeverOffpeak ? 'off-peak −50% outside Mon-Fri 06:00-10:00 UTC' : null].filter(Boolean).join(' + ') + ' applied — boundary semantics approximated, EST numbers, not quoted rates;'
      : 'levers OFF → conservative ceilings (toggles above for the EST promo-adjusted view);') +
    ' legacy rows without a requests counter understate Kimi demand. naive k = parallel-sub lower bound (k·cap ≥ every sliding-5h and weekly peak, no leg-packing); FEFO k = minimal zero-breach account count under the factory\'s first-in-first-out drain (verify: differential-tested identical against the offline plan_fit analyzer). ToS / account-pooling constraints unaudited. Quota facts as of ' + cfg.asOf + ' — sources ride with data/vendor-subscriptions.json.';
  body.appendChild(foot);
}

/* ---------------- boot ---------------- */

function setActive(i: number) {
  activeIdx = i;
  const f = factories[i];
  selectBtnName.textContent = f.name;
  selectBtnDot.style.background = f.accent;
  selectBtnDot.style.boxShadow = '0 0 6px ' + f.accent;
  closeFactoryMenu();
  document.documentElement.style.setProperty('--factory-accent', f.accent);
  loadLine.textContent = 'Loading ' + f.name + ' state…';
  loadFactory(i)
    .then((json) => {
      st = json;
      loadLine.hidden = true;
      updateStatus();
      draw();
      renderMobileLanes();
      loadLedger();
    })
    .catch((err) => {
      loadLine.textContent = 'Failed to load ' + f.name + ' state (' + (err as Error).message + ')';
    });
}

/* ---------------- repository picker (dropdown + quick search) ---------------- */

function renderFactoryList() {
  const matches = filterFactories(factories as unknown as { id: string; name: string }[], selectSearch.value);
  if (selectHighlight >= matches.length) selectHighlight = Math.max(0, matches.length - 1);
  selectList.innerHTML = '';
  matches.forEach((f, pos) => {
    const realIdx = (factories as unknown as { id: string }[]).indexOf(f as unknown as { id: string });
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'board__selectOpt' + (realIdx === activeIdx ? ' is-active' : '') + (pos === selectHighlight ? ' is-hl' : '');
    btn.dataset.factory = String(realIdx);
    const dot = document.createElement('span');
    dot.className = 'board__selectDot';
    dot.style.background = factories[realIdx].accent;
    btn.appendChild(dot);
    const name = document.createElement('span');
    name.className = 'board__selectName';
    name.textContent = f.name;
    btn.appendChild(name);
    if (realIdx === activeIdx) {
      const mark = document.createElement('span');
      mark.className = 'board__selectMark';
      mark.appendChild(icon('dot'));
      const markTxt = document.createElement('span');
      markTxt.textContent = 'live';
      mark.appendChild(markTxt);
      btn.appendChild(mark);
    }
    btn.addEventListener('click', () => setActive(realIdx));
    btn.addEventListener('mouseenter', () => {
      selectHighlight = pos;
      selectList.querySelectorAll('.board__selectOpt').forEach((o) => o.classList.remove('is-hl'));
      btn.classList.add('is-hl');
    });
    li.appendChild(btn);
    selectList.appendChild(li);
  });
  if (!matches.length) {
    const li = document.createElement('li');
    li.className = 'board__selectEmpty';
    li.textContent = 'No repository matches “' + selectSearch.value.trim() + '”';
    selectList.appendChild(li);
  }
}

function openFactoryMenu() {
  selectMenu.hidden = false;
  selectBtn.setAttribute('aria-expanded', 'true');
  selectSearch.value = '';
  selectHighlight = activeIdx;
  renderFactoryList();
  selectSearch.focus();
}

function closeFactoryMenu() {
  selectMenu.hidden = true;
  selectBtn.setAttribute('aria-expanded', 'false');
}

function moveHighlight(delta: number) {
  const opts = selectList.querySelectorAll('.board__selectOpt');
  if (!opts.length) return;
  selectHighlight = (selectHighlight + delta + opts.length) % opts.length;
  opts.forEach((o) => o.classList.remove('is-hl'));
  (opts[selectHighlight] as HTMLElement).classList.add('is-hl');
  (opts[selectHighlight] as HTMLElement).scrollIntoView({ block: 'nearest' });
}

selectBtn.addEventListener('click', () => (selectMenu.hidden ? openFactoryMenu() : closeFactoryMenu()));
selectSearch.addEventListener('input', () => { selectHighlight = 0; renderFactoryList(); });
selectSearch.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown') { ev.preventDefault(); moveHighlight(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); moveHighlight(-1); }
  else if (ev.key === 'Enter') {
    ev.preventDefault();
    const idx = Number((selectList.querySelector('.board__selectOpt.is-hl') as HTMLElement | null)?.dataset.factory ?? NaN);
    if (!Number.isNaN(idx)) setActive(idx);
  } else if (ev.key === 'Escape') { ev.preventDefault(); closeFactoryMenu(); selectBtn.focus(); }
});
document.addEventListener('click', (ev) => {
  if (!selectMenu.hidden && !tabsBox.contains(ev.target as Node)) closeFactoryMenu();
});

function renderMobileLanes() {
  if (!compact.matches || !st) return;
  mobileLanes.innerHTML = '';
  ALL_LANES.forEach((lane) => {
    const cards = cardsIn(lane.id);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'board__mobileLane';
    btn.textContent = lane.title + ' · ' + cards.length;
    btn.addEventListener('click', () => openLane(lane.id));
    li.appendChild(btn);
    mobileLanes.appendChild(li);
  });
}

function closeModal() {
  modal.hidden = true;
  document.body.style.overflow = '';
}

modal.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-close]')) closeModal();
});
bnBtn.addEventListener('click', () => {
  if (modal.hidden || document.getElementById('bottleneck-view')?.hidden) openBottlenecks();
  else closeModal();
});
(document.getElementById('bn-back') as HTMLElement).onclick = () => closeModal();
if (anBtn) {
  anBtn.addEventListener('click', () => {
    if (modal.hidden || document.getElementById('analytics-view')?.hidden) openAnalytics();
    else closeModal();
  });
}
const anBack = document.getElementById('an-back') as HTMLElement | null;
if (anBack) anBack.onclick = () => closeModal();
const anTimeFilter = document.getElementById('an-time-filter');
if (anTimeFilter) {
  anTimeFilter.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest('.anTimeBtn') as HTMLButtonElement | null;
    if (!btn) return;
    const raw = btn.dataset.days ?? '30';
    anWindowDays = raw === 'all' ? null : Math.max(1, parseInt(raw, 10) || 30);
    anTimeFilter.querySelectorAll('.anTimeBtn').forEach((b) => b.classList.toggle('is-active', b === btn));
    openAnalytics();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.hidden) closeModal();
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(draw, 120);
});
compact.addEventListener?.('change', () => { draw(); renderMobileLanes(); });
if (document.fonts?.ready) document.fonts.ready.then(draw);
setInterval(() => { loadFactory(activeIdx).then(() => { updateStatus(); draw(); loadLedger(); }).catch(() => {}); }, 60000);

setActive(0);
