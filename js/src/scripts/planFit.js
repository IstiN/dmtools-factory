/*
 * planFit.js — EXPERIMENTAL subscription plan-fit math for the analytics
 * modal (ported lean from audit/fa-reporting-data/plan_fit.py, stdlib-only
 * reference implementation; numbers must stay comparable).
 *
 * Question answered: which subscription tier combination would have covered
 * a factory's real token/request demand in the selected period, where would
 * a solo tier have throttled, and how does the cover compare to paygo.
 *
 * Model (see audit/fa-plan-fit-analyzer-2026-12-10.md §4 for caveats):
 *   * z.ai quota unit = 1 credit = 10,000 weighted tokens:
 *         credits = (prompt*m_in + cacheRead*m_cached + completion*m_out)/10000
 *     cached input COUNTS (0.56x for GLM-5.3-Flash). Standard multipliers
 *     only — promos / off-peak discounts are NOT applied (conservative).
 *   * Kimi Code quota unit = requests (rolling 5h window). Caps unpublished
 *     -> estimated, flagged on every verdict. No weekly cap on new plans.
 *   * Vendor pools are disjoint (model_scope): glm-* draws on z.ai tiers,
 *     kimi-* on Kimi tiers. A cover = k_vendor1 + k_vendor2 subs.
 *   * Windows: exact sliding 5h peak (worst [t, t+5h) span — the solver's
 *     bound), fixed 5h UTC windows (solo breach counting), ISO weeks Mon UTC.
 *   * Naive solver ONLY: k = max(ceil(peak/cap)) over the published caps.
 *     No leg-packing — k parallel subs assume legs can be pinned freely.
 *
 * Pure functions, DOM-free. Ships to the browser through the esbuild bundle
 * (window.FACTORY_PLAN_FIT) and loads in unit tests via loadModule
 * (module.exports) — same dual pattern as steps.js / flow.js.
 */
(function (root, factory) {
  var api = factory();
  /* istanbul ignore else */
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.FACTORY_PLAN_FIT = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 5h quota window in ms (vendors: rolling "5 hours after consumption"). */
  var WIN5_MS = 5 * 3600 * 1000;
  var MS_DAY = 24 * 3600 * 1000;
  var CREDITS_PER = 10000; // 1 credit = 10,000 weighted tokens (z.ai)

  function num(v) {
    var n = +v;
    return Number.isFinite(n) ? n : null;
  }

  /** non-negative finite number or fallback (null for caps, d for rates) */
  function capOf(v) {
    if (v == null) return null;
    var n = num(v);
    return n != null && n >= 0 ? n : null;
  }

  function rateOf(v, d) {
    var n = num(v);
    return n != null && n >= 0 ? n : d;
  }

  /**
   * Validate a vendor-subscriptions.json payload into the normalised shape
   * the solvers consume. Top-level garbage -> null (view renders an honest
   * "config unavailable", never invented tiers); INVALID entries are
   * skipped while valid ones survive (one typo must not blank the table);
   * no usable tier anywhere -> null.
   */
  function parseVendorTiers(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    var raw = Array.isArray(parsed.tiers) ? parsed.tiers : [];
    var tiers = [];
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i];
      if (!t || typeof t !== 'object') continue;
      var price = num(t.monthly_price);
      var vendor = typeof t.vendor === 'string' ? t.vendor : '';
      var scope = Array.isArray(t.model_scope)
        ? t.model_scope.filter(function (p) { return typeof p === 'string' && p; })
        : [];
      if (price == null || price < 0 || !vendor || !scope.length) continue;
      var est = t.estimated_fields && typeof t.estimated_fields === 'object'
        ? t.estimated_fields : {};
      tiers.push({
        vendor: vendor,
        plan: typeof t.plan === 'string' ? t.plan : vendor,
        name: typeof t.name === 'string' ? t.name : '',
        monthlyPrice: price,
        units: typeof t.units === 'string' ? t.units : '',
        per5hCap: capOf(t.per5h_cap),
        weeklyCap: capOf(t.weekly_cap),
        monthlyCap: capOf(t.monthly_cap),
        modelScope: scope,
        sourceUrl: typeof t.source_url === 'string' ? t.source_url : '',
        asOf: typeof t.as_of === 'string' ? t.as_of : '',
        estimated: t.estimated === true,
        estimatedFields: est,
        capsEstimated: Object.keys(est).some(function (k) { return k.indexOf('cap') !== -1; }),
      });
    }
    if (!tiers.length) return null;

    var mults = Object.create(null);
    var rawMults = parsed.model_quota_multipliers;
    if (rawMults && typeof rawMults === 'object' && !Array.isArray(rawMults)) {
      for (var m in rawMults) {
        if (!Object.prototype.hasOwnProperty.call(rawMults, m) || m === 'default') continue;
        var e = rawMults[m];
        if (!e || typeof e !== 'object') continue;
        var input = rateOf(e.input, -1);
        var output = rateOf(e.output, -1);
        if (input < 0 || output < 0) continue; // a coefficient set that cannot weigh anything
        mults[m] = { input: input, cacheRead: rateOf(e.cacheRead, 0), output: output };
      }
    }
    var reqCoeff = num(parsed.requests_coefficient);
    return {
      experimental: parsed.experimental === true,
      asOf: typeof parsed.as_of === 'string' ? parsed.as_of : '',
      notes: Array.isArray(parsed.notes) ? parsed.notes.filter(function (n) { return typeof n === 'string'; }) : [],
      requestsCoefficient: reqCoeff != null && reqCoeff > 0 ? reqCoeff : 1,
      multipliers: mults,
      tiers: tiers,
    };
  }

  /** Vendor whose quota pool this model draws on (config model_scope) —
   * exact id or prefix match (trailing * stripped), first scope hit wins. */
  function vendorOf(model, tiers) {
    if (model == null || model === '') return null;
    var s = String(model);
    for (var i = 0; i < tiers.length; i++) {
      var scope = tiers[i].modelScope;
      for (var j = 0; j < scope.length; j++) {
        var pat = scope[j].replace(/\*+$/, '');
        if (s === pat || s.indexOf(pat) === 0) return tiers[i].vendor;
      }
    }
    return null;
  }

  /** z.ai credits consumed by one leg row (0 for models without multipliers
   * — unknown models stay credits-silent, never an invented coefficient). */
  function rowCredits(row, mult) {
    if (!mult) return 0;
    var cacheRaw = row.cacheRead != null ? row.cacheRead : row.cache_read;
    var cacheRead = +cacheRaw || 0;
    return ((+row.prompt || 0) * mult.input +
      cacheRead * mult.cacheRead +
      (+row.completion || 0) * mult.output) / CREDITS_PER;
  }

  /** Kimi Code quota requests for one leg row (rows from the legacy producer
   * carry no requests counter -> 0, i.e. Kimi demand is under-observed there). */
  function rowRequests(row, coeff) {
    return (row.requests == null ? 0 : +row.requests || 0) * (coeff || 1);
  }

  /** Keep rows inside the modal's period (cutoff ms inclusive), all-time when
   * cutoff is null. Rows without a parsable `at` drop out of windowed views. */
  function filterRowsByCutoff(rows, cutoffMs) {
    if (!Array.isArray(rows)) return [];
    if (cutoffMs == null) return rows.slice();
    return rows.filter(function (r) {
      if (!r || typeof r.at !== 'string') return false;
      var t = Date.parse(r.at);
      return Number.isFinite(t) && t >= cutoffMs;
    });
  }

  /** Ledger span in days from the rows' own at stamps (null when none carry
   * one) — the all-time "period length" the TCO run-rate is normalised on. */
  function spanDays(rows) {
    var ts = (Array.isArray(rows) ? rows : [])
      .map(function (r) { return r && typeof r.at === 'string' ? Date.parse(r.at) : NaN; })
      .filter(function (t) { return Number.isFinite(t); });
    if (!ts.length) return null;
    return Math.max((Math.max.apply(null, ts) - Math.min.apply(null, ts)) / MS_DAY, 1 / 24);
  }

  /** Sorted [{t, v}] demand events, v > 0 only. */
  function demandEvents(rows, valueFn) {
    var ev = [];
    for (var i = 0; i < rows.length; i++) {
      var t = rows[i] && typeof rows[i].at === 'string' ? Date.parse(rows[i].at) : NaN;
      var v = valueFn(rows[i]);
      if (Number.isFinite(t) && v > 0) ev.push({ t: t, v: v });
    }
    ev.sort(function (a, b) { return a.t - b.t; });
    return ev;
  }

  /** ISO week key (Mon UTC), e.g. "2026-W49" — the weekly-cap clock. */
  function isoWeekName(ms) {
    var d = new Date(ms);
    var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    var day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    var yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
    var week = Math.ceil(((t.getTime() - yearStart) / MS_DAY + 1) / 7);
    return t.getUTCFullYear() + '-W' + (week < 10 ? '0' + week : week);
  }

  /** Exact worst (sum, window start) over any [t, t+5h) span. Two-pointer
   * over the sorted events with prefix sums — O(n), the true rolling bound. */
  function slidingPeak(events) {
    var pre = [0];
    for (var i = 0; i < events.length; i++) pre.push(pre[i] + events[i].v);
    var ts = events.map(function (e) { return e.t; });
    var best = { peak: 0, startTs: null };
    var j = 0;
    for (var i2 = 0; i2 < ts.length; i2++) {
      var lim = ts[i2] + WIN5_MS - 1e-6;
      while (j < ts.length && ts[j] <= lim) j++;
      var s = pre[j] - pre[i2];
      if (s > best.peak) best = { peak: s, startTs: ts[i2] };
    }
    return best;
  }

  /** Demand aggregated per vendor: totals, sliding-5h peak, fixed-5h window
   * sums, ISO-week sums + peaks. Empty events -> total 0 / no peaks. */
  function demandStats(events) {
    var fixed = Object.create(null);
    var weeks = Object.create(null);
    var total = 0;
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      total += e.v;
      var w = Math.floor(e.t / WIN5_MS) * WIN5_MS;
      fixed[w] = (fixed[w] || 0) + e.v;
      var wk = isoWeekName(e.t);
      weeks[wk] = (weeks[wk] || 0) + e.v;
    }
    var peakWeek = 0;
    var peakWeekName = null;
    for (var k in weeks) {
      if (weeks[k] > peakWeek) { peakWeek = weeks[k]; peakWeekName = k; }
    }
    var sp = events.length ? slidingPeak(events) : { peak: 0, startTs: null };
    return {
      total: total,
      slidingPeak5h: sp.peak,
      slidingPeakStartTs: sp.startTs,
      fixedWindows: fixed,
      weeks: weeks,
      peakWeek: peakWeek,
      peakWeekName: peakWeekName,
    };
  }

  /** Minimal parallel subs k s.t. k*cap >= every published-cap peak
   * (sliding 5h / weekly / monthly). Naive — NO leg-packing: k subs assume
   * legs can be pinned to accounts freely. */
  function naiveK(stats, tier) {
    var ks = [];
    if (tier.per5hCap) ks.push([Math.ceil(stats.slidingPeak5h / tier.per5hCap), '5h sliding peak']);
    if (tier.weeklyCap) ks.push([Math.ceil(stats.peakWeek / tier.weeklyCap), 'weekly peak']);
    if (tier.monthlyCap) ks.push([Math.ceil(stats.total / tier.monthlyCap), 'monthly total']);
    if (!ks.length) return { k: 1, binding: 'no published cap (unverifiable)' };
    var k = 1;
    for (var i = 0; i < ks.length; i++) if (ks[i][0] > k) k = ks[i][0];
    var binding = ks.filter(function (x) { return x[0] === k; })
      .map(function (x) { return x[1]; }).join(' + ');
    return { k: k, binding: binding };
  }

  /** Where a SOLO tier would throttle: fixed 5h windows above the per-5h cap
   * and ISO weeks above the weekly cap (approximation of the rolling clocks). */
  function soloBreaches(stats, tier) {
    var windows = 0;
    var byWeek = Object.create(null);
    if (tier.per5hCap) {
      for (var w in stats.fixedWindows) {
        if (stats.fixedWindows[w] > tier.per5hCap) {
          windows += 1;
          var wk = isoWeekName(+w);
          byWeek[wk] = (byWeek[wk] || 0) + 1;
        }
      }
    }
    var breachedWeeks = 0;
    if (tier.weeklyCap) {
      for (var k in stats.weeks) if (stats.weeks[k] > tier.weeklyCap) breachedWeeks += 1;
    }
    return { windows: windows, weeks: breachedWeeks, byWeek: byWeek };
  }

  /** One tier's verdict for one vendor's demand profile. */
  function solveTier(stats, tier) {
    var nk = naiveK(stats, tier);
    var cap5 = tier.per5hCap != null ? tier.per5hCap : Infinity;
    var capw = tier.weeklyCap != null ? tier.weeklyCap : Infinity;
    var breaches = soloBreaches(stats, tier);
    return {
      vendor: tier.vendor,
      plan: tier.plan,
      name: tier.name,
      units: tier.units,
      monthlyPrice: tier.monthlyPrice,
      per5hCap: tier.per5hCap,
      weeklyCap: tier.weeklyCap,
      monthlyCap: tier.monthlyCap,
      sourceUrl: tier.sourceUrl,
      asOf: tier.asOf,
      estimatedFields: tier.estimatedFields,
      capsEstimated: tier.capsEstimated,
      k: nk.k,
      binding: nk.binding,
      soloFits: stats.slidingPeak5h <= cap5 && stats.peakWeek <= capw,
      coverUsd: Math.round(nk.k * tier.monthlyPrice * 100) / 100,
      breachedWindows: breaches.windows,
      breachedWeeks: breaches.weeks,
    };
  }

  /**
   * The whole EXPERIMENTAL fit for one repo's in-window rows:
   * per vendor pool (only pools with demand — empty pools stay silent):
   *   unit, rows, Σ demand, sliding-5h peak (+start), peak week, per-tier
   *   verdicts; plus the cheapest covering combo across vendors.
   * Repos whose models carry no vendor scope produce zero vendor pools —
   * the caller renders nothing (no invented coverage).
   */
  function planFit(rows, cfg, reqCoeff) {
    var coeff = typeof reqCoeff === 'number' && reqCoeff > 0
      ? reqCoeff
      : (cfg && cfg.requestsCoefficient) || 1;
    var vendors = [];
    var seen = Object.create(null);
    for (var i = 0; i < cfg.tiers.length; i++) {
      if (!seen[cfg.tiers[i].vendor]) { seen[cfg.tiers[i].vendor] = true; vendors.push(cfg.tiers[i].vendor); }
    }
    var pools = [];
    for (var v = 0; v < vendors.length; v++) {
      var vendor = vendors[v];
      var vtiers = cfg.tiers.filter(function (t) { return t.vendor === vendor; });
      var vrows = rows.filter(function (r) { return vendorOf(r && r.model, vtiers) === vendor; });
      if (!vrows.length) continue;
      var valueFn = vendor === 'moonshot'
        ? function (r) { return rowRequests(r, coeff); }
        : function (r) { return rowCredits(r, cfg.multipliers[r.model] || null); };
      var events = demandEvents(vrows, valueFn);
      if (!events.length) continue; // scoped rows exist but none carry a quota value
      var stats = demandStats(events);
      pools.push({
        vendor: vendor,
        unit: vtiers[0].units,
        rows: vrows.length,
        total: stats.total,
        slidingPeak5h: stats.slidingPeak5h,
        slidingPeakStartTs: stats.slidingPeakStartTs,
        fixedWindows: stats.fixedWindows,
        peakWeek: stats.peakWeek,
        peakWeekName: stats.peakWeekName,
        tiers: vtiers.map(function (t) { return solveTier(stats, t); }),
      });
    }
    var parts = [];
    var totalUsd = 0;
    var anyEstimated = false;
    for (var p = 0; p < pools.length; p++) {
      var best = null;
      for (var t2 = 0; t2 < pools[p].tiers.length; t2++) {
        var tr = pools[p].tiers[t2];
        if (!best || tr.coverUsd < best.coverUsd || (tr.coverUsd === best.coverUsd && tr.k < best.k)) best = tr;
      }
      if (!best) continue;
      totalUsd += best.coverUsd;
      anyEstimated = anyEstimated || best.capsEstimated;
      parts.push({
        vendor: best.vendor,
        tier: best.plan + ' ' + best.name,
        k: best.k,
        price: best.monthlyPrice,
        costUsd: best.coverUsd,
        estimated: best.capsEstimated,
      });
    }
    totalUsd = Math.round(totalUsd * 100) / 100;
    return {
      pools: pools,
      cheapestCombo: { parts: parts, totalUsd: totalUsd, anyEstimated: anyEstimated },
    };
  }

  return {
    WIN5_MS: WIN5_MS,
    parseVendorTiers: parseVendorTiers,
    vendorOf: vendorOf,
    rowCredits: rowCredits,
    rowRequests: rowRequests,
    filterRowsByCutoff: filterRowsByCutoff,
    spanDays: spanDays,
    demandEvents: demandEvents,
    isoWeekName: isoWeekName,
    slidingPeak: slidingPeak,
    demandStats: demandStats,
    naiveK: naiveK,
    soloBreaches: soloBreaches,
    solveTier: solveTier,
    planFit: planFit,
  };
});
