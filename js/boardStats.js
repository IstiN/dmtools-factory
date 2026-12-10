var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// js/src/scripts/boardStats.ts
var boardStats_exports = {};
__export(boardStats_exports, {
  ACTIVE_WINDOW_MS: () => ACTIVE_WINDOW_MS,
  WAITING_LANES: () => WAITING_LANES,
  cardLastStamp: () => cardLastStamp,
  computeRepoOverview: () => computeRepoOverview,
  deliveredToday: () => deliveredToday,
  errorCards: () => errorCards,
  filterFactories: () => filterFactories,
  flowAverages: () => flowAverages,
  histSpans: () => histSpans,
  isMachinePipelineCard: () => isMachinePipelineCard,
  laneActive: () => laneActive,
  laneDwell: () => laneDwell,
  linkedIssueKey: () => linkedIssueKey,
  medianMs: () => medianMs,
  mergeDayStats: () => mergeDayStats,
  mergedArchiveFromSearch: () => mergedArchiveFromSearch,
  mergesPerDay: () => mergesPerDay,
  parseModelPricing: () => parseModelPricing,
  parsePricingEntry: () => parsePricingEntry,
  percentileMs: () => percentileMs,
  phaseAggregate: () => phaseAggregate,
  qualifyAll: () => qualifyAll,
  queueWait: () => queueWait,
  ratesFor: () => ratesFor,
  reworkLoopsOf: () => reworkLoopsOf,
  rowCostUsd: () => rowCostUsd,
  rowTotalTokens: () => rowTotalTokens,
  runsInWindow: () => runsInWindow,
  searchCount: () => searchCount,
  stuckCards: () => stuckCards,
  sumTokenRows: () => sumTokenRows,
  sumTokensMap: () => sumTokensMap,
  teammateLegTimings: () => teammateLegTimings,
  tokenTotals: () => tokenTotals,
  tokensFor: () => tokensFor,
  tokensKey: () => tokensKey,
  workflowRuns: () => workflowRuns
});
module.exports = __toCommonJS(boardStats_exports);
var WAITING_LANES = ["approved_queue", "queued", "blocked", "inbox", "merged_recent"];
var ACTIVE_WINDOW_MS = 30 * 60 * 1e3;
function tokenTotals(cards) {
  return sumTokenRows(cards.flatMap((c) => c.tokens ?? []));
}
function sumTokenRows(rows) {
  const out = { read: 0, write: 0, unsplit: 0, legs: 0 };
  for (const t of rows) {
    out.legs += 1;
    const prompt = typeof t.prompt === "number" ? t.prompt : null;
    const completion = typeof t.completion === "number" ? t.completion : null;
    const cacheRaw = t.cacheRead == null ? t.cache_read : t.cacheRead;
    const cacheRead = typeof cacheRaw === "number" ? cacheRaw : typeof cacheRaw === "string" && cacheRaw !== "" && !Number.isNaN(+cacheRaw) ? +cacheRaw : 0;
    if (prompt == null && completion == null) {
      out.unsplit += typeof t.total === "number" ? t.total : 0;
      continue;
    }
    out.read += (prompt ?? 0) + cacheRead;
    out.write += completion ?? 0;
  }
  return out;
}
function sumTokensMap(map) {
  if (!map || typeof map !== "object") return null;
  const rows = Object.values(map).flatMap((r) => Array.isArray(r) ? r : []);
  return sumTokenRows(rows);
}
function parsePricingEntry(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const input = +e.input;
  const output = +e.output;
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) return null;
  const cacheRaw = e.cacheRead;
  const cacheRead = cacheRaw == null ? 0 : +cacheRaw;
  return { input, output, cacheRead: Number.isFinite(cacheRead) && cacheRead >= 0 ? cacheRead : 0 };
}
function parseModelPricing(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const rates = /* @__PURE__ */ Object.create(null);
  let n = 0;
  for (const [k, v] of Object.entries(parsed)) {
    if (k === "default") continue;
    const e = parsePricingEntry(v);
    if (e) {
      rates[k] = e;
      n += 1;
    }
  }
  const defaultRates = parsePricingEntry(parsed["default"]);
  if (!n && !defaultRates) return null;
  return { rates, defaultRates };
}
function ratesFor(pricing, model) {
  if (!pricing || model == null || model === "") return null;
  const r = pricing.rates[String(model)];
  return r || pricing.defaultRates || null;
}
function rowCostUsd(row, rates) {
  if (!row || !rates) return null;
  const cost = rates.input / 1e6 * (+row.prompt || 0) + rates.output / 1e6 * (+row.completion || 0) + (rates.cacheRead || 0) / 1e6 * (+row.cacheRead || +row.cache_read || 0);
  return Math.round(cost * 1e6) / 1e6;
}
function searchCount(json) {
  if (!json || typeof json !== "object") return null;
  const n = json.total_count;
  return typeof n === "number" && n >= 0 ? n : null;
}
function filterFactories(list, q) {
  const query = q.trim().toLowerCase();
  if (!query) return [...list];
  return list.filter((f) => f.id.toLowerCase().includes(query) || f.name.toLowerCase().includes(query));
}
function mergedArchiveFromSearch(json, maxItems = 50) {
  if (!json || typeof json !== "object") return null;
  const box = json;
  if (!Array.isArray(box.items)) return null;
  const items = [];
  for (const raw of box.items) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw;
    if (typeof it.number !== "number") continue;
    if (items.length >= maxItems) break;
    const at = typeof it.closed_at === "string" ? it.closed_at : null;
    const created = typeof it.created_at === "string" ? it.created_at : null;
    const leadMs = at && created ? Date.parse(at) - Date.parse(created) : null;
    items.push({
      num: it.number,
      title: typeof it.title === "string" ? it.title : "(untitled)",
      at,
      leadMs: leadMs != null && Number.isFinite(leadMs) && leadMs >= 0 ? leadMs : null
    });
  }
  return { total: searchCount(json), items };
}
function cardLastStamp(c) {
  const h = c.history ?? [];
  const t = c.tokens ?? [];
  const stamps = [
    c.devStartedAt,
    c.approvedAt,
    c.reviewedAt,
    c.validatingAt,
    h.length ? h[h.length - 1].at : void 0,
    t.length ? t[t.length - 1].at ?? void 0 : void 0,
    c.checks?.updatedAt,
    c.checks?.runStartedAt,
    c.checks?.at,
    c.prCreated
  ];
  const found = stamps.filter((s) => typeof s === "string" && !Number.isNaN(Date.parse(s)));
  if (!found.length) return null;
  return found.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}
function isMachinePipelineCard(card, lane, machineAuthors) {
  const labels = card.labels ?? [];
  if (labels.includes("blocked")) return false;
  if (lane === "development") {
    const h = card.history ?? [];
    const lastState = h.length ? h[h.length - 1].state : "";
    if (!card.assignee && lastState === "queued") return false;
  }
  if (machineAuthors && machineAuthors.length) {
    const set = new Set(machineAuthors.map((a) => a.toLowerCase()));
    if (card.pr != null) {
      const author = (card.author ?? "").toLowerCase();
      const hasActiveMachineLabel = labels.some(
        (l) => l === "agent:review" || l === "agent:rework" || l === "pr_approved" || l === "ai_validating"
      );
      if (author && !set.has(author) && !hasActiveMachineLabel) return false;
      if (lane === "review" && !hasActiveMachineLabel) {
        const last = cardLastStamp(card);
        if (last && Date.now() - Date.parse(last) > 12 * 36e5) return false;
      }
    }
  }
  return true;
}
function enteredRecently(c, nowMs, windowMs) {
  const at = cardLastStamp(c);
  if (!at) return false;
  const age = nowMs - Date.parse(at);
  return age >= 0 && age <= windowMs;
}
function laneActive(laneId, cards, tickAtMs) {
  if (!cards.length) return false;
  if (WAITING_LANES.includes(laneId)) return false;
  if (laneId === "validating") return true;
  return cards.some((c) => enteredRecently(c, tickAtMs, ACTIVE_WINDOW_MS));
}
function queueWait(laneId, cards, tickAtMs) {
  if (!cards.length) return null;
  let head;
  let stamps;
  if (laneId === "approved_queue") {
    head = cards.find((c) => c.queuePos === 1) ?? cards[0];
    stamps = [head.approvedAt, cardLastStamp(head)];
  } else if (laneId === "queued") {
    head = cards[0];
    stamps = [cardLastStamp(head)];
  } else {
    return null;
  }
  const at = stamps.find((s) => typeof s === "string" && !Number.isNaN(Date.parse(s)));
  if (!at) return null;
  const age = tickAtMs - Date.parse(at);
  if (age < 0) return null;
  return { depth: cards.length, headAgeMs: age };
}
function qualifyAll(field, values) {
  return values.map((v) => `${field}:${v}`).join(" ");
}
function histSpans(history, nowMs, endAt) {
  const spans = [];
  let prev = null;
  const end = endAt ? Date.parse(endAt) : nowMs;
  for (const e of history) {
    if (!e.at) continue;
    const atMs = Date.parse(e.at);
    if (Number.isNaN(atMs)) continue;
    if (prev) spans.push({ state: prev.state, startMs: prev.atMs, endMs: atMs, durMs: Math.max(0, atMs - prev.atMs) });
    prev = { state: e.state, atMs };
  }
  if (prev && Number.isFinite(end)) {
    spans.push({ state: prev.state, startMs: prev.atMs, endMs: end, durMs: Math.max(0, end - prev.atMs) });
  }
  return spans;
}
function phaseAggregate(spans) {
  const by = /* @__PURE__ */ new Map();
  for (const s of spans) {
    const cur = by.get(s.state) ?? { visits: 0, totalMs: 0, maxMs: 0 };
    cur.visits += 1;
    cur.totalMs += s.durMs;
    cur.maxMs = Math.max(cur.maxMs, s.durMs);
    by.set(s.state, cur);
  }
  return [...by.entries()].map(([state, v]) => ({ state, ...v, avgMs: v.totalMs / v.visits })).sort((a, b) => b.totalMs - a.totalMs);
}
function medianMs(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
function laneDwell(cards, lane, nowMs) {
  const dwells = [];
  const leads = [];
  const leadMax = { ms: 0 };
  for (const c of cards) {
    const spans = histSpans(c.history ?? [], nowMs, c.mergedAt);
    if (!spans.length) continue;
    const inLane = spans.filter((s) => s.state === lane).reduce((acc, s) => acc + s.durMs, 0);
    dwells.push(inLane);
    if (c.mergedAt && spans[0]) {
      const lead = Math.max(0, Date.parse(c.mergedAt) - spans[0].startMs);
      leads.push(lead);
      leadMax.ms = Math.max(leadMax.ms, lead);
    }
  }
  const touched = dwells.filter((d) => d > 0);
  const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const out = {
    n: touched.length,
    avgMs: avg(touched),
    medianMs: medianMs(touched),
    maxMs: touched.length ? Math.max(...touched) : 0
  };
  if (leads.length) out.lead = { n: leads.length, avgMs: avg(leads), medianMs: medianMs(leads), maxMs: leadMax.ms };
  return out;
}
function tokensKey(card) {
  if (card.pr != null) return "pr-" + card.pr;
  if (card.issue != null) return "issue-" + card.issue;
  return null;
}
function linkedIssueKey(card) {
  if (card.pr == null) return null;
  const text = `${card.branch ?? ""}
${card.title ?? ""}`;
  const m = /(?:^|[^a-z0-9])gh-0*(\d+)/i.exec(text);
  return m ? "issue-" + parseInt(m[1], 10) : null;
}
function tokensFor(card, stream) {
  if (stream) {
    const k = tokensKey(card);
    const ik = linkedIssueKey(card);
    const primary = k && Array.isArray(stream[k]) ? stream[k] : null;
    const linked = ik && ik !== k && Array.isArray(stream[ik]) ? stream[ik] : null;
    if (primary && linked) {
      return [...linked, ...primary].sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
    }
    if (primary && primary.length) return primary;
    if (linked && linked.length) return linked;
  }
  return card.tokens ?? [];
}
function rowTotalTokens(t) {
  const prompt = typeof t.prompt === "number" ? t.prompt : null;
  const completion = typeof t.completion === "number" ? t.completion : null;
  const cacheRaw = t.cacheRead == null ? t.cache_read : t.cacheRead;
  const cacheRead = typeof cacheRaw === "number" ? cacheRaw : typeof cacheRaw === "string" && cacheRaw !== "" && !Number.isNaN(+cacheRaw) ? +cacheRaw : 0;
  if (prompt == null && completion == null) return typeof t.total === "number" ? t.total : 0;
  return (prompt ?? 0) + cacheRead + (completion ?? 0);
}
function reworkLoopsOf(card, tokens) {
  const reworkLegs = tokens.filter((t) => t.leg === "rework").length;
  const reviewLegs = tokens.filter((t) => t.leg === "review").length;
  let maxRound = 0;
  for (const l of card.labels ?? []) {
    const m = /^review-round-(\d+)$/i.exec(l);
    if (m) maxRound = Math.max(maxRound, parseInt(m[1], 10));
  }
  const reviewVisits = (card.history ?? []).filter((e) => e.state === "review").length;
  return Math.max(
    reworkLegs,
    Math.max(0, reviewLegs - 1),
    Math.max(0, maxRound - 1),
    Math.max(0, reviewVisits - 1)
  );
}
function mergesPerDay(items, days, nowMs) {
  const out = [];
  const counts = /* @__PURE__ */ new Map();
  for (const it of items) {
    if (!it.at) continue;
    const t = Date.parse(it.at);
    if (!Number.isFinite(t)) continue;
    const key = new Date(t).toISOString().slice(5, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(nowMs - i * 864e5).toISOString().slice(5, 10);
    out.push({ date: key, n: counts.get(key) ?? 0 });
  }
  return out;
}
function mergeDayStats(items, days, nowMs) {
  const per = mergesPerDay(items, days, nowMs);
  const total = per.reduce((a, d) => a + d.n, 0);
  const best = per.reduce((b, d) => !b || d.n > b.n ? { date: d.date, n: d.n } : b, null);
  return { total, perDay: total / days, best: best && best.n > 0 ? best : null };
}
function stuckCards(items, nowMs, thresholdMs) {
  const out = [];
  for (const { lane, card } of items) {
    const last = cardLastStamp(card);
    if (!last) continue;
    const t = Date.parse(last);
    if (!Number.isFinite(t)) continue;
    const ageMs = nowMs - t;
    if (ageMs >= thresholdMs) {
      out.push({ lane, pr: card.pr, issue: card.issue, title: card.title ?? "(untitled)", lastAt: last, ageMs });
    }
  }
  return out.sort((a, b) => b.ageMs - a.ageMs);
}
var BAD_VERDICTS = /* @__PURE__ */ new Set(["failure", "timed_out"]);
function errorCards(items) {
  const out = [];
  for (const { lane, card } of items) {
    const verdict = card.checks?.conclusion ?? card.checks?.verdict;
    if (verdict && BAD_VERDICTS.has(verdict)) {
      out.push({ lane, pr: card.pr, issue: card.issue, title: card.title ?? "(untitled)", verdict });
    }
  }
  return out;
}
function deliveredToday(cards, nowMs) {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const out = [];
  for (const card of cards) {
    const mergedAt = card.mergedAt;
    if (!mergedAt || !mergedAt.startsWith(today)) continue;
    const spans = histSpans(card.history ?? [], nowMs, mergedAt);
    const leadMs = spans.length ? Math.max(0, Date.parse(mergedAt) - spans[0].startMs) : null;
    out.push({ pr: card.pr, issue: card.issue, title: card.title ?? "(untitled)", mergedAt, leadMs });
  }
  return out.sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt));
}
function flowAverages(cards, nowMs) {
  const all = [];
  for (const card of cards) {
    all.push(...histSpans(card.history ?? [], nowMs, card.mergedAt));
  }
  return phaseAggregate(all);
}
function workflowRuns(json) {
  const runs = json?.workflow_runs;
  if (!Array.isArray(runs)) return [];
  const out = [];
  for (const raw of runs) {
    const r = raw;
    if (typeof r.id !== "number" || typeof r.run_started_at !== "string") continue;
    const startedMs = Date.parse(r.run_started_at);
    if (!Number.isFinite(startedMs)) continue;
    const endMs = r.conclusion != null && typeof r.updated_at === "string" ? Date.parse(r.updated_at) : NaN;
    out.push({
      id: r.id,
      // run names come from upstream workflows — strip emoji per the no-glyph rule
      name: typeof r.name === "string" ? r.name.replace(/[^\x20-\x7E]/g, "").trim() : "run",
      displayTitle: typeof r.display_title === "string" ? r.display_title : "",
      startedMs,
      endMs: Number.isFinite(endMs) ? endMs : null,
      url: typeof r.html_url === "string" ? r.html_url : "https://github.com/"
    });
  }
  return out;
}
function teammateLegTimings(runs, card, nowMs) {
  const anchors = /* @__PURE__ */ new Set();
  if (card.pr != null) anchors.add("pr-" + card.pr);
  if (card.issue != null) anchors.add("gh-" + card.issue);
  const ik = linkedIssueKey(card);
  if (ik && ik.startsWith("issue-")) anchors.add("gh-" + ik.slice("issue-".length));
  if (!anchors.size) return { items: [], groups: [] };
  const matched = [];
  for (const r of runs) {
    const title = r.displayTitle || r.name || "";
    const legMatch = /\b(dev|review|rework)\b/i.exec(title);
    if (!legMatch) continue;
    const leg = legMatch[1].toLowerCase();
    let hitAnchor = null;
    for (const a of anchors) {
      const re = new RegExp("(?:^|[^a-z0-9])" + a.replace("-", "[-#]") + "(?:$|[^0-9])", "i");
      if (re.test(title)) {
        hitAnchor = a;
        break;
      }
    }
    if (!hitAnchor) continue;
    matched.push({ leg, run: r, anchor: hitAnchor });
  }
  matched.sort((a, b) => a.run.startedMs - b.run.startedMs);
  const counts = { dev: 0, review: 0, rework: 0 };
  const items = matched.map(({ leg, run, anchor }) => {
    counts[leg] += 1;
    const running = run.endMs == null;
    const end = run.endMs ?? nowMs;
    const durMs = Math.max(0, end - run.startedMs);
    return {
      leg,
      index: counts[leg],
      id: run.id,
      startedMs: run.startedMs,
      endMs: run.endMs,
      durMs,
      running,
      url: run.url,
      anchor
    };
  });
  const order = ["dev", "review", "rework"];
  const groups = [];
  for (const leg of order) {
    const legRuns = items.filter((it) => it.leg === leg);
    if (!legRuns.length) continue;
    const totalMs = legRuns.reduce((s, r) => s + r.durMs, 0);
    groups.push({ leg, runs: legRuns, totalMs, avgMs: totalMs / legRuns.length });
  }
  return { items, groups };
}
function runsInWindow(runs, startMs, endMs) {
  return runs.filter((r) => {
    if (r.startedMs >= endMs) return false;
    const runEnd = r.endMs ?? Number.MAX_SAFE_INTEGER;
    return runEnd >= startMs;
  });
}
function percentileMs(values, p) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil(p / 100 * s.length) - 1));
  return s[idx];
}
function computeRepoOverview(tokensMap, archiveItems, snapshotMergedCards, nowMs, windowDays = 30, pricing = null) {
  const cutoffMs = windowDays != null && windowDays > 0 ? nowMs - windowDays * 864e5 : null;
  const inWin = (iso) => {
    if (cutoffMs == null) return true;
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t >= cutoffMs;
  };
  let filteredMap = null;
  if (tokensMap && typeof tokensMap === "object") {
    filteredMap = {};
    for (const [k, rows] of Object.entries(tokensMap)) {
      if (!Array.isArray(rows)) continue;
      const kept = cutoffMs == null ? rows : rows.filter((r) => inWin(r.at));
      if (kept.length) filteredMap[k] = kept;
    }
  }
  const tokens = sumTokensMap(filteredMap);
  const totalTokens = tokens ? tokens.read + tokens.write + tokens.unsplit : 0;
  const legBuckets = {
    dev: { leg: "dev", legs: 0, read: 0, write: 0, total: 0, costUsd: null },
    review: { leg: "review", legs: 0, read: 0, write: 0, total: 0, costUsd: null },
    rework: { leg: "rework", legs: 0, read: 0, write: 0, total: 0, costUsd: null },
    other: { leg: "other", legs: 0, read: 0, write: 0, total: 0, costUsd: null }
  };
  const perKeyTotals = [];
  let costUsd = 0;
  let pricedLegs = 0;
  if (filteredMap) {
    for (const [, rows] of Object.entries(filteredMap)) {
      if (!Array.isArray(rows) || !rows.length) continue;
      let keySum = 0;
      for (const r of rows) {
        const k = r.leg === "dev" || r.leg === "review" || r.leg === "rework" ? r.leg : "other";
        const sub = sumTokenRows([r]);
        const rowSum = sub.read + sub.write + sub.unsplit;
        legBuckets[k].legs += 1;
        legBuckets[k].read += sub.read;
        legBuckets[k].write += sub.write;
        legBuckets[k].total += rowSum;
        keySum += rowSum;
        const rc = rowCostUsd(r, ratesFor(pricing, r.model));
        if (rc != null) {
          costUsd += rc;
          pricedLegs += 1;
          legBuckets[k].costUsd = (legBuckets[k].costUsd ?? 0) + rc;
        }
      }
      if (keySum > 0) perKeyTotals.push(keySum);
    }
  }
  const byLeg = ["dev", "review", "rework", "other"].map((k) => legBuckets[k]).filter((b) => b.legs > 0);
  const seenPr = /* @__PURE__ */ new Set();
  const mergedRows = [];
  for (const it of archiveItems ?? []) {
    if (seenPr.has(it.num)) continue;
    if (!inWin(it.at)) continue;
    seenPr.add(it.num);
    mergedRows.push({ at: it.at, leadMs: it.leadMs ?? null });
  }
  for (const c of snapshotMergedCards) {
    if (c.pr != null && seenPr.has(c.pr)) continue;
    const mergedAt = c.mergedAt ?? null;
    if (!inWin(mergedAt)) continue;
    if (c.pr != null) seenPr.add(c.pr);
    let leadMs = null;
    if (mergedAt && c.prCreated) {
      const d = Date.parse(mergedAt) - Date.parse(c.prCreated);
      if (Number.isFinite(d) && d > 0) leadMs = d;
    } else if (mergedAt) {
      const spans = histSpans(c.history ?? [], nowMs, mergedAt);
      if (spans.length) leadMs = Math.max(0, Date.parse(mergedAt) - spans[0].startMs);
    }
    mergedRows.push({ at: mergedAt, leadMs });
  }
  const leads = mergedRows.map((r) => r.leadMs).filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  let effectiveDays = windowDays ?? 30;
  if (windowDays == null) {
    const validTs = mergedRows.map((r) => r.at ? Date.parse(r.at) : NaN).filter((t) => Number.isFinite(t));
    if (validTs.length) {
      const minTs = Math.min(...validTs);
      effectiveDays = Math.min(90, Math.max(7, Math.ceil((nowMs - minTs) / 864e5) || 1));
    } else {
      effectiveDays = 30;
    }
  }
  const sparkDays = Math.min(90, Math.max(1, effectiveDays));
  const dayStats = mergeDayStats(mergedRows, sparkDays, nowMs);
  const dailyMerges = mergesPerDay(mergedRows, sparkDays, nowMs);
  return {
    tokens,
    totalTokens,
    byLeg,
    prItemsCount: perKeyTotals.length,
    medianTokensPerPr: perKeyTotals.length ? medianMs(perKeyTotals) : null,
    avgTokensPerPr: perKeyTotals.length ? totalTokens / perKeyTotals.length : null,
    merged30d: mergedRows.length,
    perDay30d: mergedRows.length / Math.max(1, effectiveDays),
    medianLeadMs: leads.length ? medianMs(leads) : null,
    avgLeadMs: leads.length ? leads.reduce((a, b) => a + b, 0) / leads.length : null,
    p90LeadMs: leads.length ? percentileMs(leads, 90) : null,
    minLeadMs: leads.length ? Math.min(...leads) : null,
    maxLeadMs: leads.length ? Math.max(...leads) : null,
    dailyMerges,
    costUsd: pricedLegs ? costUsd : null,
    pricedLegs
  };
}
