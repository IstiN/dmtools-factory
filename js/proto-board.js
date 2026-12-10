var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// js/src/scripts/planFit.js
var require_planFit = __commonJS({
  "js/src/scripts/planFit.js"(exports, module) {
    (function(root, factory) {
      var api = factory();
      if (typeof module === "object" && module.exports) module.exports = api;
      if (root && typeof root === "object") root.FACTORY_PLAN_FIT = api;
    })(typeof globalThis !== "undefined" ? globalThis : exports, function() {
      "use strict";
      var WIN5_MS = 5 * 3600 * 1e3;
      var MS_DAY = 24 * 3600 * 1e3;
      var CREDITS_PER = 1e4;
      function num(v) {
        var n = +v;
        return Number.isFinite(n) ? n : null;
      }
      function capOf(v) {
        if (v == null) return null;
        var n = num(v);
        return n != null && n >= 0 ? n : null;
      }
      function rateOf(v, d) {
        var n = num(v);
        return n != null && n >= 0 ? n : d;
      }
      function parseVendorTiers2(parsed) {
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        var raw = Array.isArray(parsed.tiers) ? parsed.tiers : [];
        var tiers = [];
        for (var i = 0; i < raw.length; i++) {
          var t = raw[i];
          if (!t || typeof t !== "object") continue;
          var price = num(t.monthly_price);
          var vendor = typeof t.vendor === "string" ? t.vendor : "";
          var scope = Array.isArray(t.model_scope) ? t.model_scope.filter(function(p) {
            return typeof p === "string" && p;
          }) : [];
          if (price == null || price < 0 || !vendor || !scope.length) continue;
          var est = t.estimated_fields && typeof t.estimated_fields === "object" ? t.estimated_fields : {};
          tiers.push({
            vendor,
            plan: typeof t.plan === "string" ? t.plan : vendor,
            name: typeof t.name === "string" ? t.name : "",
            monthlyPrice: price,
            units: typeof t.units === "string" ? t.units : "",
            per5hCap: capOf(t.per5h_cap),
            weeklyCap: capOf(t.weekly_cap),
            monthlyCap: capOf(t.monthly_cap),
            modelScope: scope,
            sourceUrl: typeof t.source_url === "string" ? t.source_url : "",
            asOf: typeof t.as_of === "string" ? t.as_of : "",
            estimated: t.estimated === true,
            estimatedFields: est,
            capsEstimated: Object.keys(est).some(function(k) {
              return k.indexOf("cap") !== -1;
            })
          });
        }
        if (!tiers.length) return null;
        var mults = /* @__PURE__ */ Object.create(null);
        var rawMults = parsed.model_quota_multipliers;
        if (rawMults && typeof rawMults === "object" && !Array.isArray(rawMults)) {
          for (var m in rawMults) {
            if (!Object.prototype.hasOwnProperty.call(rawMults, m) || m === "default") continue;
            var e = rawMults[m];
            if (!e || typeof e !== "object") continue;
            var input = rateOf(e.input, -1);
            var output = rateOf(e.output, -1);
            if (input < 0 || output < 0) continue;
            var entry = { input, cacheRead: rateOf(e.cacheRead, 0), output };
            var pr = e.promo_half_rate;
            var pf = typeof e.promo_half_rate_from === "string" ? e.promo_half_rate_from : "";
            var pu = typeof e.promo_half_rate_until === "string" ? e.promo_half_rate_until : "";
            if (pr && typeof pr === "object" && pf && pu && rateOf(pr.input, -1) >= 0 && rateOf(pr.output, -1) >= 0) {
              entry.promo = {
                input: rateOf(pr.input, input),
                cacheRead: rateOf(pr.cacheRead, rateOf(e.cacheRead, 0)),
                output: rateOf(pr.output, output)
              };
              entry.promoFrom = pf;
              entry.promoUntil = pu;
            }
            mults[m] = entry;
          }
        }
        var rawOff = parsed.offpeak_discount;
        var offpeak = null;
        if (rawOff && typeof rawOff === "object") {
          var factor = num(rawOff.factor);
          var hours = typeof rawOff.peak_hours_utc === "string" ? rawOff.peak_hours_utc.split("-") : [];
          var fromH = hours.length === 2 ? parseInt(hours[0].slice(0, 2), 10) : NaN;
          var toH = hours.length === 2 ? parseInt(hours[1].slice(0, 2), 10) : NaN;
          if (factor != null && factor > 0 && factor <= 1 && Number.isFinite(fromH) && Number.isFinite(toH) && 0 <= fromH && fromH < toH && toH <= 24) {
            offpeak = { factor, fromH, toH, estimated: rawOff.estimated === true };
          }
        }
        var reqCoeff = num(parsed.requests_coefficient);
        return {
          experimental: parsed.experimental === true,
          asOf: typeof parsed.as_of === "string" ? parsed.as_of : "",
          notes: Array.isArray(parsed.notes) ? parsed.notes.filter(function(n) {
            return typeof n === "string";
          }) : [],
          requestsCoefficient: reqCoeff != null && reqCoeff > 0 ? reqCoeff : 1,
          multipliers: mults,
          offpeak,
          tiers
        };
      }
      function vendorOf(model, tiers) {
        if (model == null || model === "") return null;
        var s = String(model);
        for (var i = 0; i < tiers.length; i++) {
          var scope = tiers[i].modelScope;
          for (var j = 0; j < scope.length; j++) {
            var pat = scope[j].replace(/\*+$/, "");
            if (s === pat || s.indexOf(pat) === 0) return tiers[i].vendor;
          }
        }
        return null;
      }
      function rowCredits(row, mult) {
        if (!mult) return 0;
        var cacheRaw = row.cacheRead != null ? row.cacheRead : row.cache_read;
        var cacheRead = +cacheRaw || 0;
        return ((+row.prompt || 0) * mult.input + cacheRead * mult.cacheRead + (+row.completion || 0) * mult.output) / CREDITS_PER;
      }
      function rowRequests(row, coeff) {
        return (row.requests == null ? 0 : +row.requests || 0) * (coeff || 1);
      }
      function inPeakHours(tMs, offpeak) {
        var d = new Date(tMs);
        var day = d.getUTCDay();
        var h = d.getUTCHours();
        return day >= 1 && day <= 5 && h >= offpeak.fromH && h < offpeak.toH;
      }
      function rowDemand(row, vendor, cfg, reqCoeff, levers) {
        var L = levers === true ? { flash: true, offpeak: true } : levers || {};
        if (vendor === "moonshot") return rowRequests(row, reqCoeff);
        var mult = cfg.multipliers[row && row.model] || null;
        if (!mult) return 0;
        var inp = mult.input, ca = mult.cacheRead, ou = mult.output;
        if (L.flash && mult.promo) {
          var day = typeof row.at === "string" && row.at.length >= 10 ? row.at.slice(0, 10) : "";
          if (day && mult.promoFrom <= day && day <= mult.promoUntil) {
            inp = mult.promo.input;
            ca = mult.promo.cacheRead;
            ou = mult.promo.output;
          }
        }
        var cacheRaw = row.cacheRead != null ? row.cacheRead : row.cache_read;
        var v = ((+row.prompt || 0) * inp + (+cacheRaw || 0) * ca + (+row.completion || 0) * ou) / CREDITS_PER;
        if (L.offpeak && cfg.offpeak && !inPeakHours(Date.parse(row.at), cfg.offpeak)) v *= cfg.offpeak.factor;
        return v;
      }
      function fefoSimulate(events, tier, k) {
        var cap5 = tier.per5hCap != null ? tier.per5hCap : Infinity;
        var capw = tier.weeklyCap != null ? tier.weeklyCap : Infinity;
        var acts = [];
        var breaches = 0, firstBreachTs = null, activationTs = null;
        for (var i = 0; i < events.length; i++) {
          var e = events[i];
          var wk = isoWeekName(e.t);
          var placed = false;
          for (var a = 0; a < acts.length; a++) {
            var acc = acts[a];
            while (acc.deq.length && acc.deq[0].t <= e.t - WIN5_MS) acc.deq.shift();
            if (acc.wk !== wk) {
              acc.wk = wk;
              acc.wkSum = 0;
            }
            var s5 = 0;
            for (var q = 0; q < acc.deq.length; q++) s5 += acc.deq[q].v;
            if (s5 + e.v <= cap5 + 1e-9 && acc.wkSum + e.v <= capw + 1e-9) {
              acc.deq.push({ t: e.t, v: e.v });
              acc.wkSum += e.v;
              placed = true;
              if (a === k - 1 && activationTs == null) activationTs = e.t;
              break;
            }
          }
          if (!placed) {
            if (acts.length < k) {
              acts.push({ deq: [{ t: e.t, v: e.v }], wk, wkSum: e.v });
              if (acts.length === k && activationTs == null) activationTs = e.t;
            } else {
              breaches += 1;
              if (firstBreachTs == null) firstBreachTs = e.t;
            }
          }
        }
        return { breaches, firstBreachTs, fullActivationTs: activationTs };
      }
      function fefoSolve(events, tier, kNaive) {
        var cap5 = tier.per5hCap;
        if (cap5 == null) cap5 = Infinity;
        var over = 0, maxRow = 0, firstOverTs = null;
        for (var i = 0; i < events.length; i++) {
          if (events[i].v > cap5) {
            over += 1;
            if (firstOverTs == null) firstOverTs = events[i].t;
          }
          if (events[i].v > maxRow) maxRow = events[i].v;
        }
        if (over) {
          return {
            k: null,
            infeasible: true,
            overCapRows: over,
            maxSingleRow: Math.round(maxRow * 10) / 10,
            firstBreachTs: fmtIsoMinute(firstOverTs),
            reason: "single-leg demand exceeds the per-5h cap at some k \u2014 legs cannot be split"
          };
        }
        var start = Math.max(Math.floor(kNaive) || 1, 1);
        var walk = [];
        var lowerProbe = Math.max(1, start - 1);
        if (lowerProbe < start) {
          var probe = fefoSimulate(events, tier, lowerProbe);
          walk.push([lowerProbe, probe.breaches, probe.firstBreachTs]);
        }
        for (var k = start; k <= start + 200; k++) {
          var sim = fefoSimulate(events, tier, k);
          walk.push([k, sim.breaches, sim.firstBreachTs]);
          if (sim.breaches === 0) {
            var lower = walk.length >= 2 ? walk[walk.length - 2] : null;
            return {
              k,
              infeasible: false,
              breachesAtLowerK: lower ? lower[1] : null,
              firstBreachAtLowerTs: lower ? fmtIsoMinute(lower[2]) : null,
              fullActivationTs: fmtIsoMinute(sim.fullActivationTs)
            };
          }
        }
        return {
          k: null,
          infeasible: true,
          overCapRows: 0,
          maxSingleRow: Math.round(maxRow * 10) / 10,
          firstBreachTs: null,
          reason: "no zero-breach k within naive k + 200"
        };
      }
      function fmtIsoMinute(ms) {
        return ms == null ? null : new Date(ms).toISOString().slice(0, 16) + "Z";
      }
      function filterRowsByCutoff2(rows, cutoffMs) {
        if (!Array.isArray(rows)) return [];
        if (cutoffMs == null) return rows.slice();
        return rows.filter(function(r) {
          if (!r || typeof r.at !== "string") return false;
          var t = Date.parse(r.at);
          return Number.isFinite(t) && t >= cutoffMs;
        });
      }
      function spanDays2(rows) {
        var ts = (Array.isArray(rows) ? rows : []).map(function(r) {
          return r && typeof r.at === "string" ? Date.parse(r.at) : NaN;
        }).filter(function(t) {
          return Number.isFinite(t);
        });
        if (!ts.length) return null;
        return Math.max((Math.max.apply(null, ts) - Math.min.apply(null, ts)) / MS_DAY, 1 / 24);
      }
      function demandEvents(rows, valueFn) {
        var ev = [];
        for (var i = 0; i < rows.length; i++) {
          var t = rows[i] && typeof rows[i].at === "string" ? Date.parse(rows[i].at) : NaN;
          var v = valueFn(rows[i]);
          if (Number.isFinite(t) && v > 0) ev.push({ t, v });
        }
        ev.sort(function(a, b) {
          return a.t - b.t;
        });
        return ev;
      }
      function isoWeekName(ms) {
        var d = new Date(ms);
        var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
        var day = t.getUTCDay() || 7;
        t.setUTCDate(t.getUTCDate() + 4 - day);
        var yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
        var week = Math.ceil(((t.getTime() - yearStart) / MS_DAY + 1) / 7);
        return t.getUTCFullYear() + "-W" + (week < 10 ? "0" + week : week);
      }
      function slidingPeak(events) {
        var pre = [0];
        for (var i = 0; i < events.length; i++) pre.push(pre[i] + events[i].v);
        var ts = events.map(function(e) {
          return e.t;
        });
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
      function demandStats(events) {
        var fixed = /* @__PURE__ */ Object.create(null);
        var weeks = /* @__PURE__ */ Object.create(null);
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
          if (weeks[k] > peakWeek) {
            peakWeek = weeks[k];
            peakWeekName = k;
          }
        }
        var sp = events.length ? slidingPeak(events) : { peak: 0, startTs: null };
        return {
          total,
          slidingPeak5h: sp.peak,
          slidingPeakStartTs: sp.startTs,
          fixedWindows: fixed,
          weeks,
          peakWeek,
          peakWeekName
        };
      }
      function naiveK(stats, tier) {
        var ks = [];
        if (tier.per5hCap) ks.push([Math.ceil(stats.slidingPeak5h / tier.per5hCap), "5h sliding peak"]);
        if (tier.weeklyCap) ks.push([Math.ceil(stats.peakWeek / tier.weeklyCap), "weekly peak"]);
        if (tier.monthlyCap) ks.push([Math.ceil(stats.total / tier.monthlyCap), "monthly total"]);
        if (!ks.length) return { k: 1, binding: "no published cap (unverifiable)" };
        var k = 1;
        for (var i = 0; i < ks.length; i++) if (ks[i][0] > k) k = ks[i][0];
        var binding = ks.filter(function(x) {
          return x[0] === k;
        }).map(function(x) {
          return x[1];
        }).join(" + ");
        return { k, binding };
      }
      function soloBreaches(stats, tier) {
        var windows = 0;
        var byWeek = /* @__PURE__ */ Object.create(null);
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
        return { windows, weeks: breachedWeeks, byWeek };
      }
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
          breachedWeeks: breaches.weeks
        };
      }
      function planFit3(rows, cfg, reqCoeff, opts) {
        opts = opts || {};
        var levers = {
          flash: opts.flash != null ? !!opts.flash : !!opts.promos,
          offpeak: opts.offpeak != null ? !!opts.offpeak : !!opts.promos
        };
        var coeff = typeof reqCoeff === "number" && reqCoeff > 0 ? reqCoeff : cfg && cfg.requestsCoefficient || 1;
        var vendors = [];
        var seen = /* @__PURE__ */ Object.create(null);
        for (var i = 0; i < cfg.tiers.length; i++) {
          if (!seen[cfg.tiers[i].vendor]) {
            seen[cfg.tiers[i].vendor] = true;
            vendors.push(cfg.tiers[i].vendor);
          }
        }
        var pools = [];
        for (var v = 0; v < vendors.length; v++) {
          var vendor = vendors[v];
          var vtiers = cfg.tiers.filter(function(t) {
            return t.vendor === vendor;
          });
          var vrows = rows.filter(function(r) {
            return vendorOf(r && r.model, vtiers) === vendor;
          });
          if (!vrows.length) continue;
          var valueFn = function(r) {
            return rowDemand(r, vendor, cfg, coeff, levers);
          };
          var events = demandEvents(vrows, valueFn);
          if (!events.length) continue;
          var stats = demandStats(events);
          var tierRows = vtiers.map(function(t) {
            return solveTier(stats, t);
          });
          for (var tr = 0; tr < tierRows.length; tr++) tierRows[tr].fefo = fefoSolve(events, tierRows[tr], tierRows[tr].k);
          pools.push({
            vendor,
            unit: vtiers[0].units,
            rows: vrows.length,
            total: stats.total,
            slidingPeak5h: stats.slidingPeak5h,
            slidingPeakStartTs: stats.slidingPeakStartTs,
            fixedWindows: stats.fixedWindows,
            peakWeek: stats.peakWeek,
            peakWeekName: stats.peakWeekName,
            tiers: tierRows
          });
        }
        var parts = [];
        var totalUsd = 0;
        var anyEstimated = false;
        for (var p = 0; p < pools.length; p++) {
          var best = null;
          for (var t2 = 0; t2 < pools[p].tiers.length; t2++) {
            var trr = pools[p].tiers[t2];
            var fefoK = trr.fefo && trr.fefo.k != null ? trr.fefo.k : null;
            var kEff = fefoK != null ? fefoK : trr.k;
            var cover = Math.round(kEff * trr.monthlyPrice * 100) / 100;
            var cand = {
              vendor: trr.vendor,
              tier: trr.plan + " " + trr.name,
              k: kEff,
              naiveK: trr.k,
              fefoK,
              fitted: fefoK != null ? "fefo" : "naive",
              price: trr.monthlyPrice,
              costUsd: cover,
              estimated: trr.capsEstimated,
              fefo: trr.fefo
            };
            if (!best || cand.fitted === "fefo" && best.fitted !== "fefo" || cand.fitted === best.fitted && (cover < best.costUsd || cover === best.costUsd && cand.k < best.k)) best = cand;
          }
          if (!best) continue;
          totalUsd += best.costUsd;
          anyEstimated = anyEstimated || best.estimated;
          parts.push(best);
        }
        totalUsd = Math.round(totalUsd * 100) / 100;
        return {
          pools,
          cheapestCombo: { parts, totalUsd, anyEstimated, levers }
        };
      }
      return {
        WIN5_MS,
        parseVendorTiers: parseVendorTiers2,
        vendorOf,
        rowCredits,
        rowRequests,
        rowDemand,
        filterRowsByCutoff: filterRowsByCutoff2,
        spanDays: spanDays2,
        demandEvents,
        isoWeekName,
        slidingPeak,
        demandStats,
        naiveK,
        soloBreaches,
        solveTier,
        fefoSimulate,
        fefoSolve,
        planFit: planFit3
      };
    });
  }
});

// js/src/data/protoBoard.ts
var factories = [
  {
    id: "fa",
    name: "flutter_agent_harness",
    accent: "#22d3ee",
    stateUrl: "https://raw.githubusercontent.com/IstiN/flutter_agent_harness/factory-data/data/fa-state.json",
    tokensAsset: "agents-tokens.json",
    machineAuthors: ["ai-teammate", "vabhzw17eg2qu4m9-bit"]
  },
  {
    id: "dart",
    name: "dmtools-dart",
    accent: "#34d399",
    stateUrl: "https://raw.githubusercontent.com/epam/dmtools-dart/factory-data/data/dart-state.json",
    tokensAsset: "agents-tokens.json",
    machineAuthors: ["ai-teammate", "vabhzw17eg2qu4m9-bit"]
  },
  {
    id: "agents",
    name: "dmtools-agents",
    accent: "#a78bfa",
    stateUrl: "https://raw.githubusercontent.com/IstiN/dmtools-agents/factory-data/data/agents-state.json",
    tokensAsset: "agents-tokens.json",
    machineAuthors: ["ai-teammate", "vabhzw17eg2qu4m9-bit"]
  }
];
var laneOrder = [
  { id: "development", title: "Development" },
  { id: "pr_created", title: "PR created" },
  { id: "pr_validation", title: "PR validation" },
  { id: "review", title: "Review" },
  { id: "approved_queue", title: "Approved queue \xB7 FIFO" },
  { id: "validating", title: "Validating \xB7 mutex" },
  { id: "merged_recent", title: "Merged \xB7 24h" }
];
var backlogColumns = [
  { id: "in_dev", title: "In dev \xB7 assigned" },
  { id: "queued", title: "agent:dev queued" },
  { id: "blocked", title: "Blocked \xB7 owner hold" },
  { id: "inbox", title: "Inbox" }
];
var badgeLabels = [
  "pr_approved",
  "ai_validated",
  "ai_pr_reviewed",
  "ai_validating",
  "dependencies",
  "agent:dev",
  "agent:review",
  "agent:rework",
  "github_actions"
];
var terminals = [
  { side: "left", x: 2.5, y: 16, laneId: "development" },
  { side: "left", x: 2.5, y: 29, laneId: "pr_created" },
  { side: "left", x: 2.5, y: 42, laneId: "pr_validation" },
  { side: "left", x: 2.5, y: 55, laneId: "review" },
  { side: "right", x: 97.5, y: 24, laneId: "approved_queue" },
  { side: "right", x: 97.5, y: 44, laneId: "validating" },
  { side: "right", x: 97.5, y: 64, laneId: "merged_recent" },
  { side: "top", x: 21, y: 7, labelSide: "left", laneId: "blocked" },
  { side: "top", x: 38, y: 10.5, labelSide: "left", laneId: "inbox" },
  { side: "top", x: 45, y: 14, labelSide: "right", laneId: "in_dev" },
  { side: "top", x: 58, y: 17.5, labelSide: "right", laneId: "queued" }
];
var SEA = [0, 246, 255];
var LILAC = [184, 150, 255];
var mixColor = (t) => SEA.map((c, i) => Math.round(c + (LILAC[i] - c) * t));

// js/src/scripts/boardStats.ts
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

// js/src/scripts/proto-board.ts
var planFit = __toESM(require_planFit());
var ALL_LANES = [...laneOrder, ...backlogColumns];
var TITLES = Object.fromEntries(ALL_LANES.map((l) => [l.id, l.title]));
var board = document.getElementById("board");
var svg = document.getElementById("wires");
var cube = document.getElementById("cube");
var modal = document.getElementById("phase-modal");
var statusEl = document.getElementById("tick-status");
var loadLine = document.getElementById("load-status");
var tabsBox = document.getElementById("factory-select");
var selectBtn = document.getElementById("factory-btn");
var selectBtnName = document.getElementById("factory-btn-name");
var selectBtnDot = document.getElementById("factory-btn-dot");
var selectMenu = document.getElementById("factory-menu");
var selectSearch = document.getElementById("factory-search");
var selectList = document.getElementById("factory-list");
var selectHighlight = 0;
var mobileLanes = document.getElementById("mobile-lanes");
var STALE_AFTER_MS = 30 * 60 * 1e3;
var compact = window.matchMedia("(max-width: 900px)");
var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var activeIdx = 0;
var st = null;
var cache = {};
var wires = [];
var pulseFrame = 0;
async function loadFactory(i) {
  const f = factories[i];
  if (cache[f.id]) return cache[f.id];
  const res = await fetch(f.stateUrl, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  cache[f.id] = json;
  return json;
}
function cardsIn(laneId) {
  if (!st) return [];
  return st.lanes?.[laneId] ?? st.backlog?.[laneId] ?? [];
}
function allCards() {
  return ALL_LANES.flatMap((l) => cardsIn(l.id));
}
function tickMs() {
  const t = st?.tick?.at ? Date.parse(st.tick.at) : NaN;
  return Number.isNaN(t) ? Date.now() : t;
}
function cardKey(c) {
  return String(c.pr ?? c.issue ?? "\u2014");
}
function cardKind(c) {
  return c.pr != null ? "pull" : "issues";
}
function cardUrl(c) {
  if (typeof c.url === "string" && c.url) return c.url;
  const repo = st?.repo ?? "";
  return c.pr != null ? `https://github.com/${repo}/pull/${c.pr}` : `https://github.com/${repo}/issues/${c.issue}`;
}
function cardLastAt(c) {
  const h = c.history ?? [];
  return (h.length ? h[h.length - 1].at : void 0) ?? c.prCreated ?? c.devStartedAt ?? null;
}
function cardTokens(c) {
  const agg = tokenTotals([{ tokens: tokensFor(c, tokensStream()) }]);
  return agg.read + agg.write + agg.unsplit;
}
var tokensStreams = {};
function tokensStream() {
  return st ? tokensStreams[st.factory] ?? null : null;
}
function fmtTokens(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Math.round(n / 1e3) + "k";
  return String(n);
}
function fmtUsd(n) {
  if (!Number.isFinite(n)) return "\u2014";
  if (n > 0 && n < 0.01) return "$" + n.toFixed(4);
  return "$" + n.toFixed(2);
}
var tokenTotalsEl = document.getElementById("token-totals");
function renderTokenTotals() {
  if (!st) return;
  const fromFile = ledgerCache[ledgerKey()]?.tokens;
  const t = fromFile ?? tokenTotals(allCards());
  if (!t.legs) {
    tokenTotalsEl.textContent = "TOKENS \u2014";
    tokenTotalsEl.title = "This factory does not publish per-leg token usage yet (read = prompt + cache, write = completion)";
    return;
  }
  const sum = t.read + t.write + t.unsplit;
  tokenTotalsEl.textContent = "TOKENS \xB7 R " + fmtTokens(t.read) + " \xB7 W " + fmtTokens(t.write);
  tokenTotalsEl.title = (fromFile ? "All-time token stream (data/" + factories[activeIdx].tokensAsset + " on the factory-data branch)" : "Token spend across snapshot cards") + " \xB7 read = prompt + cacheRead, write = completion \xB7 " + fmtTokens(sum) + " total across " + t.legs + " legs" + (t.unsplit ? " \xB7 +" + fmtTokens(t.unsplit) + " rows carry no prompt/completion split" : "");
}
var ledgerEl = document.getElementById("factory-ledger");
function ledgerKey() {
  return factories[activeIdx].id;
}
var LEDGER_TTL_MS = 10 * 60 * 1e3;
var ledgerCache = {};
async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
async function loadLedger() {
  if (!st) return;
  const f = factories[activeIdx];
  const repo = st.repo;
  const cached = ledgerCache[f.id];
  if (cached && Date.now() - cached.at < LEDGER_TTL_MS) {
    renderLedger(f.id);
    return;
  }
  const q = (s) => "https://api.github.com/search/issues?q=" + encodeURIComponent(s);
  const [tokens, merged, issues] = await Promise.all([
    fetchJson(`https://raw.githubusercontent.com/${repo}/factory-data/data/${f.tokensAsset}`).then((d) => {
      const map = d;
      tokensStreams[f.id] = map;
      return sumTokensMap(map);
    }).catch(() => {
      tokensStreams[f.id] = null;
      return null;
    }),
    fetchJson(q(`repo:${repo} is:pr is:merged ${qualifyAll("author", f.machineAuthors)}`)).then(searchCount).catch(() => null),
    fetchJson(q(`repo:${repo} is:issue is:closed ${qualifyAll("assignee", f.machineAuthors)}`)).then(searchCount).catch(() => null)
  ]);
  ledgerCache[f.id] = { tokens, merged, issues, at: Date.now() };
  renderLedger(f.id);
}
function renderLedger(id) {
  const f = factories.find((x) => x.id === id);
  const l = ledgerCache[id];
  if (!f || !l) return;
  const parts = [];
  if (l.merged != null) parts.push("merged " + l.merged + " PRs");
  if (l.issues != null) parts.push(l.issues + " issues done");
  if (l.tokens) {
    parts.push("R " + fmtTokens(l.tokens.read) + " \xB7 W " + fmtTokens(l.tokens.write));
    parts.push(l.tokens.legs + " legs");
  }
  ledgerEl.textContent = "LEDGER \xB7 " + (parts.length ? parts.join(" \xB7 ") + " \xB7 ALL TIME" : "no all-time sources yet");
  ledgerEl.title = "All-time factory ledger (the snapshot above is a live window: open work + 24h merges) \xB7 merged = PRs authored by " + f.machineAuthors.join(" / ") + " \xB7 issues done = closed issues assigned to them \xB7 tokens = every leg in data/" + f.tokensAsset + " on the factory-data branch" + (l.tokens ? "" : " \xB7 this factory does not publish a tokens stream yet (dmtools-agents#1108)");
  updateMergedLabel(l.merged);
  renderTokenTotals();
  updateBottleneckChip();
}
function updateMergedLabel(allTime) {
  if (allTime == null) return;
  const label = svg.querySelector('.board__label[data-lane="merged_recent"]');
  if (!label) return;
  const txt = label.textContent ?? "";
  if (txt.includes("\u03A3")) label.textContent = txt.replace(/ · Σ\d+.*$/, "") + " \xB7 \u03A3" + allTime;
  else label.textContent = txt + " \xB7 \u03A3" + allTime;
}
function humanize(ms) {
  if (ms < 0) ms = 0;
  const m = Math.floor(ms / 6e4);
  if (m < 1) return Math.max(1, Math.round(ms / 1e3)) + "s";
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h " + m % 60 + "m";
  return Math.floor(h / 24) + "d " + h % 24 + "h";
}
function since(iso) {
  return Date.now() - new Date(iso).getTime();
}
var SVG_NS = "http://www.w3.org/2000/svg";
var ICON_PATHS = {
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
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>'
};
function icon(name, cls) {
  const svg2 = document.createElementNS(SVG_NS, "svg");
  svg2.setAttribute("viewBox", "0 0 16 16");
  svg2.setAttribute("class", "iconIco" + (cls ? " " + cls : ""));
  svg2.setAttribute("aria-hidden", "true");
  svg2.innerHTML = '<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (ICON_PATHS[name] ?? "") + "</g>";
  return svg2;
}
function el(name, attrs, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const k in attrs) node.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(node);
  return node;
}
function rgb(c, a) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a ?? 1})`;
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function route(t, padX, padY, tx, ty) {
  if (t.side === "left" || t.side === "right") {
    const dir = t.side === "left" ? -1 : 1;
    const sx = padX + dir * 40;
    let ex = tx - dir * (Math.abs(ty - padY) + 18);
    if (dir > 0 && ex < sx || dir < 0 && ex > sx) ex = sx;
    return `M ${padX} ${padY} L ${sx} ${padY} L ${ex} ${ty} L ${tx} ${ty}`;
  }
  if (Math.abs(tx - padX) < 2) return `M ${padX} ${padY} L ${tx} ${ty}`;
  return `M ${padX} ${padY} L ${tx} ${ty + (t.side === "top" ? 14 : -14)} L ${tx} ${ty}`;
}
function draw() {
  if (pulseFrame) cancelAnimationFrame(pulseFrame);
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  wires = [];
  if (compact.matches || !st) return;
  const b = board.getBoundingClientRect();
  const c = cube.getBoundingClientRect();
  svg.setAttribute("viewBox", `0 0 ${b.width} ${b.height}`);
  svg.setAttribute("width", String(b.width));
  svg.setAttribute("height", String(b.height));
  const defs = el("defs", {}, svg);
  const filter = el("filter", { id: "wireGlow", x: "-60%", y: "-60%", width: "220%", height: "220%" }, defs);
  el("feGaussianBlur", { stdDeviation: "3.4", result: "b" }, filter);
  const merge = el("feMerge", {}, filter);
  el("feMergeNode", { in: "b" }, merge);
  el("feMergeNode", { in: "SourceGraphic" }, merge);
  terminals.forEach((t, i) => {
    const cards = cardsIn(t.laneId);
    const tx = t.x / 100 * b.width;
    const ty = t.y / 100 * b.height;
    let padX, padY;
    if (t.side === "left") {
      padX = c.left - b.left;
      padY = c.top - b.top + c.height / 2 + (-66 + i * 30);
    } else if (t.side === "right") {
      padX = c.right - b.left;
      padY = c.top - b.top + c.height / 2 + (-60 + (i - 4) * 30);
    } else {
      const topIdx = terminals.filter((x) => x.side === "top").indexOf(t);
      const topCount = terminals.filter((x) => x.side === "top").length;
      const frac = topCount > 1 ? topIdx / (topCount - 1) : 0.5;
      padX = c.left - b.left + c.width * (0.08 + 0.84 * frac);
      padY = c.top - b.top;
    }
    const color = mixColor(t.x / 100);
    const active = laneActive(t.laneId, cards, tickMs());
    const path = el("path", {
      d: route(t, padX, padY, tx, ty),
      class: "board__wire",
      stroke: rgb(color, cards.length ? 0.45 : 0.2),
      "data-lane": t.laneId
    }, svg);
    el("rect", { x: padX - 4, y: padY - 4, width: 8, height: 8, class: "board__pad", stroke: rgb(color, 0.9) }, svg);
    const g = el("g", {
      class: "board__term",
      "data-lane": t.laneId,
      tabindex: "0",
      role: "button",
      "aria-label": `${TITLES[t.laneId]} \u2014 ${cards.length} tickets`
    }, svg);
    if (cards.length && active) {
      el("circle", { cx: tx, cy: ty, r: 5, fill: rgb(color, 0.35), filter: "url(#wireGlow)" }, g);
      el("circle", { cx: tx, cy: ty, r: 3.2, fill: rgb(color, 1) }, g);
    } else if (cards.length) {
      el("circle", {
        cx: tx,
        cy: ty,
        r: 4.4,
        fill: "#060606",
        stroke: rgb(color, 0.9),
        "stroke-width": 1.4,
        "stroke-dasharray": "2.6 2.2",
        class: "is-waiting"
      }, g);
    } else {
      el("circle", { cx: tx, cy: ty, r: 4, fill: "#060606", stroke: rgb(color, 0.9), "stroke-width": 1.4 }, g);
    }
    el("circle", { cx: tx, cy: ty, r: 14, fill: "transparent", class: "board__hit" }, g);
    const wait = queueWait(t.laneId, cards, tickMs());
    const allTime = t.laneId === "merged_recent" ? ledgerCache[st?.factory ?? ""]?.merged : void 0;
    const baseText = `${pad2(i + 1)} \xB7 ${TITLES[t.laneId]} \xB7 ${cards.length}` + (allTime != null ? " \xB7 \u03A3" + allTime : "");
    const label = el("text", { class: "board__label", fill: rgb(color, cards.length ? 0.85 : 0.4), "data-lane": t.laneId }, g);
    if (t.side === "left") {
      label.setAttribute("x", String(tx + 4));
      label.setAttribute("text-anchor", "start");
      label.setAttribute("y", String(ty + 15));
    } else if (t.side === "right") {
      label.setAttribute("x", String(tx - 4));
      label.setAttribute("text-anchor", "end");
      label.setAttribute("y", String(ty + 15));
    } else if (t.labelSide === "left") {
      label.setAttribute("x", String(tx - 11));
      label.setAttribute("text-anchor", "end");
      label.setAttribute("y", String(ty + 4));
    } else {
      label.setAttribute("x", String(tx + 11));
      label.setAttribute("text-anchor", "start");
      label.setAttribute("y", String(ty + 4));
    }
    if (wait) {
      label.textContent = "";
      const main = document.createElementNS(SVG_NS, "tspan");
      main.textContent = baseText;
      const clock = document.createElementNS(SVG_NS, "tspan");
      clock.setAttribute("class", "board__wait");
      clock.textContent = " \xB7 " + humanize(wait.headAgeMs);
      label.appendChild(main);
      label.appendChild(clock);
      try {
        const lx = parseFloat(label.getAttribute("x") ?? "0");
        const wMain = main.getComputedTextLength();
        const wClock = clock.getComputedTextLength();
        const gx = t.labelSide === "left" ? lx - wMain - wClock - 18 : lx + wMain + wClock + 4;
        const ico = icon("hourglass", "board__waitIco");
        ico.setAttribute("x", String(gx));
        ico.setAttribute("y", String(ty - 8));
        ico.setAttribute("width", "13");
        ico.setAttribute("height", "13");
        g.appendChild(ico);
      } catch {
      }
    } else {
      label.textContent = baseText;
    }
    wires.push({ laneId: t.laneId, path, color });
    g.addEventListener("mouseenter", () => hot(t.laneId, true));
    g.addEventListener("mouseleave", () => hot(t.laneId, false));
    g.addEventListener("click", () => openLane(t.laneId));
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        openLane(t.laneId);
      }
    });
  });
  animateIn();
  renderTokenTotals();
  updateBottleneckChip();
  startPulses();
}
function hot(laneId, on) {
  const w = wires.find((x) => x.laneId === laneId);
  if (!w) return;
  w.path.classList.toggle("is-hot", on);
  const label = svg.querySelector(`.board__label[data-lane="${laneId}"]`);
  if (label) label.classList.toggle("is-hot", on);
}
function animateIn() {
  wires.forEach((w, i) => {
    if (reduceMotion) return;
    const len = w.path.getTotalLength();
    w.path.style.transition = "none";
    w.path.style.strokeDasharray = String(len);
    w.path.style.strokeDashoffset = String(len);
    void w.path.getBoundingClientRect();
    w.path.style.transition = `stroke-dashoffset 850ms cubic-bezier(0.22,0.61,0.36,1) ${150 + i * 50}ms`;
    w.path.style.strokeDashoffset = "0";
  });
}
function startPulses() {
  if (reduceMotion) return;
  const now = tickMs();
  const travelers = wires.filter((w) => laneActive(w.laneId, cardsIn(w.laneId), now)).map((w, i) => {
    const dot = el("circle", { r: 2.4, fill: rgb(w.color, 0.95), filter: "url(#wireGlow)", class: "board__pulse" }, svg);
    return { dot, path: w.path, offset: i * 0.29, speed: 2400 + i % 5 * 380 };
  });
  const t0 = performance.now();
  const tick = (now2) => {
    travelers.forEach((t) => {
      const len = t.path.getTotalLength();
      const pos = ((now2 - t0) / t.speed + t.offset) % 1 * len;
      const pt = t.path.getPointAtLength(pos);
      t.dot.setAttribute("cx", String(pt.x));
      t.dot.setAttribute("cy", String(pt.y));
    });
    pulseFrame = requestAnimationFrame(tick);
  };
  pulseFrame = requestAnimationFrame(tick);
}
function updateStatus() {
  if (!st) {
    statusEl.textContent = "\u2014";
    return;
  }
  const age = since(st.tick.at);
  const stale = age > STALE_AFTER_MS;
  statusEl.textContent = (stale ? "STALE \xB7 " : "LIVE \xB7 ") + humanize(age) + " ago";
  statusEl.classList.toggle("is-stale", stale);
}
function snapshotCards() {
  if (!st) return [];
  const out = [];
  for (const lane of ALL_LANES) out.push(...st.lanes[lane.id] ?? []);
  return out;
}
function renderLaneAvg(laneId) {
  const strip = document.getElementById("lane-avg");
  strip.innerHTML = "";
  if (!st) return;
  const now = Date.now();
  const d = laneDwell(snapshotCards(), laneId, now);
  if (laneId === "merged_recent") {
    if (!d.lead || !d.lead.n) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.title = "Across the merged PRs in the snapshot (24h window). Lead = first seen \u2192 merged.";
    var chips = [
      ["merged (24h)", d.lead.n + " PR" + (d.lead.n === 1 ? "" : "s")],
      ["avg lead", humanize(d.lead.avgMs)],
      ["median lead", humanize(d.lead.medianMs)],
      ["max lead", humanize(d.lead.maxMs)]
    ];
  } else {
    if (!d.n) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.title = "Across every snapshot card that passed this lane (open work + 24h merged). Dwell = total time a card spent in this lane.";
    var chips = [
      ["through lane", d.n + " card" + (d.n === 1 ? "" : "s")],
      ["avg dwell", humanize(d.avgMs)],
      ["median dwell", humanize(d.medianMs)],
      ["max dwell", humanize(d.maxMs)]
    ];
    if (d.lead) {
      chips.push(["avg lead \u2192 merge", humanize(d.lead.avgMs)]);
      chips.push(["median lead", humanize(d.lead.medianMs)]);
    }
  }
  chips.forEach(([k, v]) => {
    const chip = document.createElement("div");
    chip.className = "laneAvg__chip";
    const kk = document.createElement("span");
    kk.className = "laneAvg__k";
    kk.textContent = k;
    const vv = document.createElement("span");
    vv.className = "laneAvg__v";
    vv.textContent = v;
    chip.appendChild(kk);
    chip.appendChild(vv);
    strip.appendChild(chip);
  });
}
function openLane(laneId) {
  if (!st) return;
  showLaneView();
  const cards = cardsIn(laneId);
  document.getElementById("lane-eyebrow").textContent = "LANE \xB7 " + st.factory.toUpperCase();
  document.getElementById("lane-title").textContent = TITLES[laneId] ?? laneId;
  const allTime = ledgerCache[ledgerKey()]?.merged;
  document.getElementById("lane-summary").textContent = cards.length + " ticket" + (cards.length === 1 ? "" : "s") + " \xB7 snapshot " + humanize(since(st.tick.at)) + " ago" + (laneId === "merged_recent" && allTime != null ? " \xB7 " + allTime + " merged all-time" : "");
  renderLaneAvg(laneId);
  const box = document.getElementById("lane-tickets");
  box.innerHTML = "";
  if (!cards.length) {
    const p = document.createElement("p");
    p.className = "phaseModal__empty";
    p.textContent = "Empty lane \u2014 nothing in flight here right now.";
    box.appendChild(p);
  }
  cards.forEach((c) => box.appendChild(ticketCard(c, laneId)));
  if (laneId === "merged_recent") appendMergedArchive(box);
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  modal.querySelector(".phaseModal__close")?.focus();
}
var archiveCache = {};
var ARCHIVE_TTL_MS = 10 * 60 * 1e3;
var archiveSeq = 0;
async function fetchMergedArchive() {
  const f = factories[activeIdx];
  const repo = st?.repo ?? "";
  const cached = archiveCache[f.id];
  if (cached && Date.now() - cached.at < ARCHIVE_TTL_MS) return cached;
  const since2 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
  const q = "https://api.github.com/search/issues?q=" + encodeURIComponent(
    `repo:${repo} is:pr is:merged ${qualifyAll("author", f.machineAuthors)} merged:>${since2}`
  ) + "&per_page=100";
  let parsed = null;
  try {
    parsed = mergedArchiveFromSearch(await fetchJson(q));
  } catch {
    parsed = null;
  }
  const next = parsed ? { total: parsed.total, items: parsed.items, at: Date.now() } : { total: null, items: null, at: Date.now() };
  archiveCache[f.id] = next;
  return next;
}
async function appendMergedArchive(box) {
  const seq = ++archiveSeq;
  const section = document.createElement("div");
  section.className = "arcBox";
  const head = document.createElement("div");
  head.className = "arcBox__head";
  head.textContent = "ARCHIVE \xB7 BEYOND 24H";
  const body = document.createElement("div");
  body.className = "arcBox__body";
  body.textContent = "Loading merged history\u2026";
  section.appendChild(head);
  section.appendChild(body);
  box.appendChild(section);
  const a = await fetchMergedArchive();
  if (seq !== archiveSeq || modal.hidden) return;
  body.innerHTML = "";
  if (!a.items) {
    body.textContent = "Merged history unavailable right now (GitHub rate limit).";
    return;
  }
  if (!a.items.length) {
    body.textContent = "No merges by the machine in the last 30 days.";
    return;
  }
  const allTime = ledgerCache[factories[activeIdx].id]?.merged;
  head.textContent = "ARCHIVE \xB7 BEYOND 24H \u2014 " + a.items.length + " merges in 30d" + (allTime != null ? " \xB7 " + allTime + " all-time" : "");
  const list = document.createElement("div");
  list.className = "arcList";
  const nowMs = Date.now();
  const perDay = mergesPerDay(a.items, 30, nowMs);
  const dayStats = mergeDayStats(a.items, 30, nowMs);
  const leads = a.items.map((r) => r.leadMs).filter((v) => typeof v === "number" && v > 0);
  const maxN = Math.max(1, ...perDay.map((d) => d.n));
  const dash = document.createElement("div");
  dash.className = "arcDash";
  const sparkWrap = document.createElement("div");
  const spark = document.createElement("div");
  spark.className = "arcSpark";
  perDay.forEach((d) => {
    const bar = document.createElement("span");
    bar.className = "arcSpark__bar" + (dayStats.best && d.date === dayStats.best.date ? " is-best" : "");
    bar.style.height = d.n ? Math.max(8, Math.round(d.n / maxN * 100)) + "%" : "2px";
    bar.title = d.date + " \xB7 " + d.n + " merge" + (d.n === 1 ? "" : "s");
    spark.appendChild(bar);
  });
  const axis = document.createElement("div");
  axis.className = "arcSpark__axis";
  axis.innerHTML = "<span>" + perDay[0].date + "</span><span>merges / day \xB7 30d</span><span>" + perDay[29].date + "</span>";
  sparkWrap.appendChild(spark);
  sparkWrap.appendChild(axis);
  const chips = document.createElement("div");
  chips.className = "arcChips";
  const chipPairs = [
    ["merges 30d", String(dayStats.total), ""],
    ["avg / day", dayStats.perDay.toFixed(1), ""],
    ["best day", dayStats.best ? dayStats.best.date + " \xB7 " + dayStats.best.n : "\u2014", dayStats.best ? dayStats.best.n + " merges on " + dayStats.best.date : ""],
    ["median lead", leads.length ? humanize(medianMs(leads)) : "\u2014", "created \u2192 merged, across archived PRs that report both stamps"],
    ["avg lead", leads.length ? humanize(leads.reduce((x, y) => x + y, 0) / leads.length) : "\u2014", "created \u2192 merged, 30d archive"]
  ];
  chipPairs.forEach(([k, v, tip]) => {
    const chip = document.createElement("div");
    chip.className = "arcChip";
    if (tip) chip.title = tip;
    const kk = document.createElement("span");
    kk.className = "arcChip__k";
    kk.textContent = k;
    const vv = document.createElement("span");
    vv.className = "arcChip__v";
    vv.textContent = v;
    chip.appendChild(kk);
    chip.appendChild(vv);
    chips.appendChild(chip);
  });
  dash.appendChild(sparkWrap);
  dash.appendChild(chips);
  body.appendChild(dash);
  a.items.forEach((r) => {
    const row = document.createElement("a");
    row.className = "arcRow";
    row.href = cardUrl({ pr: r.num });
    row.target = "_blank";
    row.rel = "noopener";
    const id = document.createElement("span");
    id.className = "arcRow__id";
    id.textContent = "#" + r.num;
    const title = document.createElement("span");
    title.className = "arcRow__title";
    title.textContent = r.title;
    const when = document.createElement("span");
    when.className = "arcRow__when";
    when.textContent = r.at ? new Date(r.at).toISOString().slice(5, 10) : "\u2014";
    row.appendChild(id);
    row.appendChild(title);
    row.appendChild(when);
    list.appendChild(row);
  });
  body.appendChild(list);
}
function showLaneView() {
  document.getElementById("lane-view").hidden = false;
  document.getElementById("ticket-view").hidden = true;
  document.getElementById("bottleneck-view").hidden = true;
  const anView = document.getElementById("analytics-view");
  if (anView) anView.hidden = true;
}
function badgeChip(label) {
  const chip = document.createElement("span");
  chip.className = "phaseModal__chip" + (badgeLabels.includes(label) ? " phaseModal__chip--route" : "");
  chip.textContent = label;
  return chip;
}
function ticketCard(c, laneId) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "tkCard";
  const head = document.createElement("div");
  head.className = "tkCard__head";
  const id = document.createElement("span");
  id.className = "tkCard__id";
  id.textContent = "#" + cardKey(c);
  head.appendChild(id);
  (c.labels ?? []).slice(0, 3).forEach((l) => head.appendChild(badgeChip(l)));
  const dur = document.createElement("span");
  dur.className = "tkCard__dur";
  const lastAt = cardLastAt(c);
  dur.textContent = lastAt ? humanize(since(lastAt)) : "\u2014";
  head.appendChild(dur);
  const title = document.createElement("p");
  title.className = "tkCard__title";
  title.textContent = c.title ?? "(untitled)";
  const foot = document.createElement("div");
  foot.className = "tkCard__foot";
  const status = document.createElement("span");
  status.className = "tkCard__status";
  const tok = cardTokens(c);
  status.appendChild(icon("play"));
  const statusTxt = document.createElement("span");
  statusTxt.className = "tkCard__statusTxt";
  statusTxt.textContent = (c.assignee ?? c.author ?? "\u2014") + (tok ? " \xB7 " + fmtTokens(tok) + " tok" : "");
  status.appendChild(statusTxt);
  foot.appendChild(status);
  foot.appendChild(historyRail(c));
  card.appendChild(head);
  card.appendChild(title);
  card.appendChild(foot);
  card.addEventListener("click", () => {
    ticketFrom = "lane";
    openTicket(c, laneId);
  });
  return card;
}
function historyRail(c) {
  const wrap = document.createElement("div");
  wrap.className = "tkRail";
  const h = c.history ?? [];
  h.forEach((_entry, i) => {
    if (i > 0) {
      const line = document.createElement("span");
      line.className = "tkRail__line";
      wrap.appendChild(line);
    }
    const dot = document.createElement("span");
    const isLast = i === h.length - 1;
    dot.className = "tkRail__dot" + (isLast ? " is-here" : "");
    dot.title = h[i].state + (h[i].at ? " \xB7 " + h[i].at.slice(0, 16).replace("T", " ") : "");
    wrap.appendChild(dot);
  });
  return wrap;
}
var runsCache = /* @__PURE__ */ new Map();
var RUNS_TTL_MS = 5 * 60 * 1e3;
async function fetchRuns(sha) {
  const hit = runsCache.get(sha);
  if (hit && Date.now() - hit.at < RUNS_TTL_MS) return hit.failed ? null : hit.runs;
  try {
    const res = await fetch("https://api.github.com/repos/" + st?.repo + "/actions/runs?head_sha=" + sha + "&per_page=100", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const runs = workflowRuns(await res.json());
    runsCache.set(sha, { runs, at: Date.now(), failed: false });
    return runs;
  } catch {
    runsCache.set(sha, { runs: [], at: Date.now(), failed: true });
    return null;
  }
}
var teammateRunsCache = /* @__PURE__ */ new Map();
async function fetchTeammateRuns() {
  const repo = st?.repo ?? "";
  if (!repo) return null;
  const hit = teammateRunsCache.get(repo);
  if (hit && Date.now() - hit.at < RUNS_TTL_MS) return hit.failed ? null : hit.runs;
  try {
    const res = await fetch("https://api.github.com/repos/" + repo + "/actions/workflows/ai-teammate.yml/runs?per_page=100", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const runs = workflowRuns(await res.json());
    teammateRunsCache.set(repo, { runs, at: Date.now(), failed: false });
    return runs;
  } catch {
    teammateRunsCache.set(repo, { runs: [], at: Date.now(), failed: true });
    return null;
  }
}
function renderLegTimings(box, groups, fallbackTokens) {
  box.innerHTML = "";
  if (!groups.length) {
    if (!fallbackTokens.length) {
      const p = document.createElement("p");
      p.className = "phaseModal__empty";
      p.textContent = "No agent leg runs recorded for this card yet.";
      box.appendChild(p);
      return;
    }
    const counts = {};
    fallbackTokens.forEach((t) => {
      const k = t.leg || "leg";
      (counts[k] = counts[k] ?? []).push(t);
    });
    Object.entries(counts).forEach(([leg, rows]) => {
      const row = document.createElement("div");
      row.className = "tkFlow";
      const rowTop = document.createElement("div");
      rowTop.className = "tkFlow__row";
      const label = document.createElement("span");
      label.className = "tkFlow__label";
      label.textContent = leg;
      const visits = document.createElement("span");
      visits.className = "tkFlow__visits";
      visits.textContent = "\xD7" + rows.length;
      rowTop.appendChild(label);
      rowTop.appendChild(visits);
      const itemsWrap = document.createElement("div");
      itemsWrap.className = "tkLegItems";
      rows.forEach((r, idx) => {
        const chip = document.createElement("span");
        chip.className = "tkLegChip";
        const idxEl = document.createElement("span");
        idxEl.className = "tkLegChip__idx";
        idxEl.textContent = leg + " #" + (idx + 1);
        const whenEl = document.createElement("span");
        whenEl.className = "tkLegChip__when";
        whenEl.textContent = r.at ? r.at.slice(5, 16).replace("T", " ") : "\u2014";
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
    const row = document.createElement("div");
    row.className = "tkFlow";
    const rowTop = document.createElement("div");
    rowTop.className = "tkFlow__row";
    const label = document.createElement("span");
    label.className = "tkFlow__label";
    label.textContent = g.leg;
    const visits = document.createElement("span");
    visits.className = "tkFlow__visits";
    visits.textContent = g.runs.length > 1 ? "\xD7" + g.runs.length : "\xD71";
    const avg = document.createElement("span");
    avg.className = "tkFlow__avg";
    avg.title = "average duration per " + g.leg + " leg";
    avg.textContent = "avg " + humanize(g.avgMs);
    const total = document.createElement("span");
    total.className = "tkFlow__total";
    total.title = "sum of all " + g.leg + " legs";
    total.textContent = "\u03A3 " + humanize(g.totalMs);
    rowTop.appendChild(label);
    rowTop.appendChild(visits);
    rowTop.appendChild(avg);
    rowTop.appendChild(total);
    const bar = document.createElement("div");
    bar.className = "tkFlow__bar";
    const fill = document.createElement("span");
    fill.className = "hue--" + g.leg;
    fill.style.width = Math.max(4, Math.round(g.totalMs / maxTotal * 100)) + "%";
    bar.appendChild(fill);
    const itemsWrap = document.createElement("div");
    itemsWrap.className = "tkLegItems";
    g.runs.forEach((r) => {
      const a = document.createElement("a");
      a.className = "tkLegChip";
      a.href = r.url;
      a.target = "_blank";
      a.rel = "noopener";
      const hh = new Date(r.startedMs).toISOString().slice(11, 16);
      a.title = g.leg + " #" + r.index + " (" + r.anchor + ") \xB7 " + humanize(r.durMs) + (r.running ? " (running)" : "") + " \xB7 started " + hh + " UTC \u2014 open GitHub Actions run";
      const idxEl = document.createElement("span");
      idxEl.className = "tkLegChip__idx";
      idxEl.textContent = g.leg + " #" + r.index;
      const durEl = document.createElement("span");
      durEl.className = "tkLegChip__dur";
      durEl.textContent = humanize(r.durMs) + (r.running ? "\u2026" : "");
      const whenEl = document.createElement("span");
      whenEl.className = "tkLegChip__when";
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
function runLink(r) {
  const a = document.createElement("a");
  a.className = "tkRuns__link";
  a.href = r.url;
  a.target = "_blank";
  a.rel = "noopener";
  a.title = r.name + (r.endMs ? " \xB7 " + humanize(r.endMs - r.startedMs) : " \xB7 running") + " \xB7 started " + new Date(r.startedMs).toISOString().slice(11, 19) + " UTC \u2014 opens the run on GitHub";
  a.appendChild(icon("external"));
  const txt = document.createElement("span");
  txt.textContent = r.name || "run";
  a.appendChild(txt);
  return a;
}
function decorateRunWithLinks(row, runs, startMs, endMs, branchFallback) {
  const slot = document.createElement("span");
  slot.className = "tkRuns";
  const inWindow = runs ? runsInWindow(runs, startMs, endMs) : [];
  if (inWindow.length) {
    const shown = inWindow.slice(0, 3);
    shown.forEach((r) => slot.appendChild(runLink(r)));
    if (inWindow.length > shown.length) {
      const more = document.createElement("span");
      more.className = "tkRuns__more";
      more.textContent = "+" + (inWindow.length - shown.length);
      more.title = inWindow.slice(3).map((r) => r.name).join(", ");
      slot.appendChild(more);
    }
  } else if (runs) {
    return;
  } else if (branchFallback) {
    const a = document.createElement("a");
    a.className = "tkRuns__link";
    a.href = branchFallback;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = "Workflow runs for this branch on GitHub";
    a.appendChild(icon("external"));
    const txt = document.createElement("span");
    txt.textContent = "runs";
    a.appendChild(txt);
    slot.appendChild(a);
  } else {
    return;
  }
  row.appendChild(slot);
}
function timelineHue(state) {
  if (["development", "pr_created", "assigned", "agent:dev queued"].includes(state)) return "hue--dev";
  if (["pr_validation", "validating"].includes(state)) return "hue--validate";
  if (state === "review" || state.includes("review")) return "hue--review";
  if (["merged_recent", "merged"].includes(state)) return "hue--merged";
  if (["approved_queue", "queued"].includes(state)) return "hue--queue";
  return "hue--hold";
}
function openTicket(c, laneId) {
  document.getElementById("lane-view").hidden = true;
  document.getElementById("ticket-view").hidden = false;
  document.getElementById("bottleneck-view").hidden = true;
  const anView = document.getElementById("analytics-view");
  if (anView) anView.hidden = true;
  document.getElementById("ticket-eyebrow").textContent = "TICKET \xB7 " + (st?.factory ?? "").toUpperCase() + " \xB7 " + cardKind(c).toUpperCase() + " #" + cardKey(c);
  document.getElementById("ticket-title").textContent = "#" + cardKey(c) + " \u2014 " + (c.title ?? "");
  document.getElementById("ticket-gh").setAttribute("href", cardUrl(c));
  const chips = document.getElementById("ticket-chips");
  chips.innerHTML = "";
  (c.labels ?? []).forEach((l) => chips.appendChild(badgeChip(l)));
  if (c.author) chips.appendChild(badgeChip("author: " + c.author));
  if (c.assignee) chips.appendChild(badgeChip("assignee: " + c.assignee));
  if (c.branch) chips.appendChild(badgeChip(c.branch));
  const history = document.getElementById("ticket-history");
  history.innerHTML = "";
  const h = c.history ?? [];
  const nowMs = Date.now();
  const spans = histSpans(h, nowMs, c.mergedAt ?? null);
  const phases = phaseAggregate(spans);
  const maxPhase = Math.max(1, ...phases.map((p) => p.totalMs));
  const flow = document.getElementById("ticket-flow");
  flow.innerHTML = "";
  if (!phases.length) {
    const p = document.createElement("p");
    p.className = "phaseModal__empty";
    p.textContent = "No phase history recorded yet.";
    flow.appendChild(p);
  }
  phases.forEach((p) => {
    const row = document.createElement("div");
    row.className = "tkFlow" + (p.state === h[h.length - 1]?.state ? " is-here" : "");
    const rowTop = document.createElement("div");
    rowTop.className = "tkFlow__row";
    const label = document.createElement("span");
    label.className = "tkFlow__label";
    label.textContent = p.state;
    const visits = document.createElement("span");
    visits.className = "tkFlow__visits";
    visits.textContent = p.visits > 1 ? "\xD7" + p.visits : "";
    const avg = document.createElement("span");
    avg.className = "tkFlow__avg";
    avg.title = "avg per visit";
    avg.textContent = "avg " + humanize(p.avgMs);
    const total = document.createElement("span");
    total.className = "tkFlow__total";
    total.textContent = humanize(p.totalMs);
    rowTop.appendChild(label);
    rowTop.appendChild(visits);
    rowTop.appendChild(avg);
    rowTop.appendChild(total);
    const bar = document.createElement("div");
    bar.className = "tkFlow__bar";
    const fill = document.createElement("span");
    fill.style.width = Math.max(4, Math.round(p.totalMs / maxPhase * 100)) + "%";
    bar.appendChild(fill);
    row.appendChild(rowTop);
    row.appendChild(bar);
    flow.appendChild(row);
  });
  const tl = document.getElementById("ticket-timeline");
  tl.innerHTML = "";
  if (spans.length) {
    const bar = document.createElement("div");
    bar.className = "tkTimeline";
    spans.forEach((s) => {
      const seg = document.createElement("span");
      seg.className = "tkTimeline__seg " + timelineHue(s.state);
      seg.style.flexGrow = String(Math.max(1, s.durMs / 1e3));
      const hh = s.startMs ? new Date(s.startMs).toISOString().slice(11, 16) : "\u2014";
      seg.title = s.state + " \xB7 " + humanize(s.durMs) + " \xB7 from " + hh + " UTC";
      bar.appendChild(seg);
    });
    tl.appendChild(bar);
    const legend = document.createElement("p");
    legend.className = "tkTimeline__legend";
    legend.textContent = spans.length + " phase" + (spans.length === 1 ? "" : "s") + (c.mergedAt ? " \xB7 ends at merge" : " \xB7 ends now") + " \xB7 hover for detail";
    tl.appendChild(legend);
  } else {
    const p = document.createElement("p");
    p.className = "phaseModal__empty";
    p.textContent = "Timeline unavailable (no timestamps).";
    tl.appendChild(p);
  }
  const maxDur = Math.max(1, ...spans.map((s) => s.durMs));
  const histRows = [];
  h.forEach((entry, i) => {
    const next = h[i + 1]?.at;
    const dur = entry.at ? next ? new Date(next).getTime() - new Date(entry.at).getTime() : since(entry.at) : null;
    const startMs = entry.at ? Date.parse(entry.at) : NaN;
    const endMs = next ? Date.parse(next) : c.mergedAt ? Date.parse(c.mergedAt) : Date.now();
    const li = document.createElement("li");
    li.className = "tkHist" + (i === h.length - 1 ? " is-here" : "");
    const row = document.createElement("div");
    row.className = "tkHist__row";
    const label = document.createElement("span");
    label.className = "tkHist__label";
    label.textContent = entry.state;
    const when = document.createElement("code");
    when.textContent = entry.at ? entry.at.slice(5, 16).replace("T", " ") : "\u2014";
    const durEl = document.createElement("span");
    durEl.className = "tkHist__dur";
    durEl.textContent = dur != null ? humanize(dur) : "\u2014";
    row.appendChild(label);
    row.appendChild(when);
    row.appendChild(durEl);
    const bar = document.createElement("div");
    bar.className = "tkHist__bar";
    const fill = document.createElement("span");
    if (dur != null) fill.style.width = Math.round(dur / maxDur * 100) + "%";
    bar.appendChild(fill);
    li.appendChild(row);
    li.appendChild(bar);
    history.appendChild(li);
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) histRows.push({ li, startMs, endMs });
  });
  const raw = document.getElementById("ticket-raw");
  raw.open = false;
  const summary = raw.querySelector("summary");
  summary.innerHTML = "";
  summary.appendChild(icon("play", "tkRawChev"));
  const summaryTxt = document.createElement("span");
  summaryTxt.textContent = "Raw history \xB7 " + h.length + " transition" + (h.length === 1 ? "" : "s");
  summary.appendChild(summaryTxt);
  if (c.head && st) {
    const fb = c.branch ? "https://github.com/" + st.repo + "/actions?query=branch%3A" + encodeURIComponent('"' + c.branch + '"') : null;
    fetchRuns(c.head).then((runs) => {
      if (modal.hidden) return;
      histRows.forEach((r) => decorateRunWithLinks(r.li, runs, r.startMs, r.endMs, fb));
      raw.title = runs && runs.length ? runs.length + " workflow runs on this head \u2014 per-phase links open the matching run" : runs ? "No runs for this head sha \u2014 links fall back to the branch run list" : "GitHub API rate-limited \u2014 links fall back to the branch run list";
    });
  }
  const tokensBox = document.getElementById("ticket-tokens");
  tokensBox.innerHTML = "";
  const tokens = tokensFor(c, tokensStream());
  const legsBox = document.getElementById("ticket-legs");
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
    const p = document.createElement("p");
    p.className = "phaseModal__empty";
    p.textContent = "No token spend recorded for this card yet.";
    tokensBox.appendChild(p);
  } else {
    const table = document.createElement("table");
    table.className = "tkTokens";
    const thead = document.createElement("thead");
    thead.innerHTML = "<tr><th>Leg</th><th>Model</th><th>Read</th><th>Write</th><th>Tokens</th><th>Cache read</th></tr>";
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    tokens.forEach((t) => {
      const tr = document.createElement("tr");
      const splitless = t.prompt == null && t.completion == null;
      const read = (t.prompt ?? 0) + (t.cacheRead ?? 0);
      const rowTotal = rowTotalTokens(t);
      const cells = [
        t.leg,
        t.model ?? "\u2014",
        splitless ? "\u2014" : fmtTokens(read),
        splitless ? "\u2014" : fmtTokens(t.completion ?? 0),
        fmtTokens(rowTotal),
        t.cacheRead ? fmtTokens(t.cacheRead) : "\u2014"
      ];
      cells.forEach((v) => {
        const td = document.createElement("td");
        td.textContent = String(v);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tokensBox.appendChild(table);
    const agg = tokenTotals([{ tokens }]);
    const totalSum = agg.read + agg.write + agg.unsplit;
    const total = document.createElement("p");
    total.className = "phaseModal__empty";
    total.textContent = "Total: " + fmtTokens(totalSum) + " tokens across " + tokens.length + " legs \xB7 R " + fmtTokens(agg.read) + " / W " + fmtTokens(agg.write) + (agg.unsplit ? " / +" + fmtTokens(agg.unsplit) + " unsplit" : "") + " \xB7 model " + (tokens[tokens.length - 1]?.model ?? "\u2014");
    tokensBox.appendChild(total);
  }
  const rework = reworkLoopsOf(c, tokens);
  const stats = document.getElementById("ticket-stats");
  stats.innerHTML = "";
  const totalMs = spans.length ? spans[spans.length - 1].endMs - spans[0].startMs : null;
  const pairs = [
    [c.mergedAt ? "Lead \u2192 merge" : "Lead time", totalMs != null ? humanize(totalMs) : "\u2014"],
    ["Phase visits", String(h.length)],
    ["Rework loops", "\xD7" + rework]
  ];
  pairs.forEach(([k, v]) => {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    stats.appendChild(dt);
    stats.appendChild(dd);
  });
  document.getElementById("ticket-gh").setAttribute("href", cardUrl(c));
  document.getElementById("ticket-back").onclick = () => {
    if (ticketFrom === "bn") openBottlenecks();
    else openLane(laneId);
  };
}
var BN_STUCK_MS = 45 * 60 * 1e3;
var BN_STUCK_STORAGE_MS = 6 * 36e5;
var BN_PIPELINE = /* @__PURE__ */ new Set(["development", "pr_created", "pr_validation", "review", "validating"]);
var bnBtn = document.getElementById("bottleneck-btn");
var ticketFrom = "lane";
function laneCardPairs() {
  if (!st) return [];
  const out = [];
  for (const lane of ALL_LANES) for (const card of st.lanes[lane.id] ?? []) out.push({ lane: lane.id, card });
  return out;
}
function stuckNow(pairs, now) {
  const f = factories[activeIdx];
  const live = pairs.filter((p) => p.lane !== "merged_recent");
  const pipeline = live.filter((p) => BN_PIPELINE.has(p.lane) && isMachinePipelineCard(p.card, p.lane, f.machineAuthors));
  const storage = live.filter((p) => !BN_PIPELINE.has(p.lane) && isMachinePipelineCard(p.card, p.lane, f.machineAuthors));
  return [
    ...stuckCards(pipeline, now, BN_STUCK_MS),
    ...stuckCards(storage, now, BN_STUCK_STORAGE_MS)
  ].sort((a, b) => b.ageMs - a.ageMs);
}
function updateBottleneckChip() {
  if (!st) return;
  const f = factories[activeIdx];
  const now = Date.now();
  const pairs = laneCardPairs();
  const stuck = stuckNow(pairs, now);
  const errs = errorCards(pairs.filter((p) => p.lane !== "merged_recent" && isMachinePipelineCard(p.card, p.lane, f.machineAuthors)));
  const done = deliveredToday(pairs.map((p) => p.card), now);
  const set = (id, n) => {
    const el2 = document.getElementById(id);
    if (el2) {
      el2.textContent = n > 99 ? "99+" : String(n);
      el2.classList.toggle("is-hot", n > 0);
    }
  };
  set("bn-stuck", stuck.length);
  set("bn-err", errs.length);
  set("bn-done", done.length);
}
function bnRow(num, issue, title, meta, metaCls, lane, card) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "bnRow";
  const id = document.createElement("span");
  id.className = "bnRow__id";
  id.textContent = "#" + (num ?? issue ?? "\u2014");
  const ttl = document.createElement("span");
  ttl.className = "bnRow__title";
  ttl.textContent = title;
  ttl.title = title;
  const laneEl = document.createElement("span");
  laneEl.className = "bnRow__lane";
  laneEl.textContent = TITLES[lane] ?? lane;
  const metaEl = document.createElement("span");
  metaEl.className = "bnRow__meta " + metaCls;
  metaEl.textContent = meta;
  row.appendChild(id);
  row.appendChild(ttl);
  row.appendChild(laneEl);
  row.appendChild(metaEl);
  row.addEventListener("click", () => {
    ticketFrom = "bn";
    openTicket(card, lane);
  });
  return row;
}
function bnEmpty(box, text) {
  const p = document.createElement("p");
  p.className = "phaseModal__empty";
  p.textContent = text;
  box.appendChild(p);
}
function openBottlenecks() {
  if (!st) return;
  const f = factories[activeIdx];
  document.getElementById("lane-view").hidden = true;
  document.getElementById("ticket-view").hidden = true;
  document.getElementById("bottleneck-view").hidden = false;
  const anView = document.getElementById("analytics-view");
  if (anView) anView.hidden = true;
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  modal.querySelector(".phaseModal__close")?.focus();
  document.getElementById("bn-eyebrow").textContent = "BOTTLENECKS \xB7 " + st.factory.toUpperCase() + " \xB7 snapshot " + humanize(since(st.tick.at)) + " ago";
  const now = Date.now();
  const pairs = laneCardPairs();
  const stuck = stuckNow(pairs, now);
  const stuckBox = document.getElementById("bn-stuck-list");
  stuckBox.innerHTML = "";
  if (!stuck.length) bnEmpty(stuckBox, "Nothing stuck \u2014 every active machine card moved in the last 45m.");
  stuck.slice(0, 8).forEach((sItem) => {
    const card = pairs.find((p) => (p.card.pr ?? p.card.issue) === (sItem.pr ?? sItem.issue) && p.lane === sItem.lane)?.card;
    stuckBox.appendChild(bnRow(sItem.pr, sItem.issue, sItem.title, humanize(sItem.ageMs) + " idle", "is-warn", sItem.lane, card));
  });
  if (stuck.length > 8) {
    const more = document.createElement("p");
    more.className = "bnMore";
    more.textContent = "+" + (stuck.length - 8) + " more stuck";
    stuckBox.appendChild(more);
  }
  const errs = errorCards(pairs.filter((p) => p.lane !== "merged_recent" && isMachinePipelineCard(p.card, p.lane, f.machineAuthors)));
  const errBox = document.getElementById("bn-err-list");
  errBox.innerHTML = "";
  if (!errs.length) bnEmpty(errBox, "No failing checks right now.");
  errs.slice(0, 8).forEach((e) => {
    const card = pairs.find((p) => (p.card.pr ?? p.card.issue) === (e.pr ?? e.issue) && p.lane === e.lane)?.card;
    errBox.appendChild(bnRow(e.pr, e.issue, e.title, e.verdict, "is-bad", e.lane, card));
  });
  const done = deliveredToday(pairs.map((p) => p.card), now);
  const doneBox = document.getElementById("bn-done-list");
  doneBox.innerHTML = "";
  if (!done.length) bnEmpty(doneBox, "Nothing merged today (UTC) yet.");
  const head = document.createElement("p");
  head.className = "bnBig";
  head.textContent = String(done.length) + " delivered";
  doneBox.appendChild(head);
  done.slice(0, 8).forEach((d) => {
    const card = pairs.map((p) => p.card).find((c) => (c.pr ?? c.issue) === (d.pr ?? d.issue));
    doneBox.appendChild(bnRow(d.pr, d.issue, d.title, d.leadMs != null ? "lead " + humanize(d.leadMs) : "\u2014", "is-good", "merged_recent", card));
  });
  const flow = document.getElementById("bn-flow");
  flow.innerHTML = "";
  const ag = flowAverages(pairs.map((p) => p.card), now);
  if (!ag.length) bnEmpty(flow, "No phase history in this snapshot yet.");
  const maxAvg = Math.max(1, ...ag.map((a) => a.avgMs));
  ag.forEach((a) => {
    const row = document.createElement("div");
    row.className = "bnFlow";
    const top = document.createElement("div");
    top.className = "bnFlow__row";
    const label = document.createElement("span");
    label.className = "bnFlow__label";
    label.textContent = a.state + (a.visits > 1 ? " \xD7" + a.visits : "");
    const avg = document.createElement("span");
    avg.className = "bnFlow__avg";
    avg.textContent = "avg " + humanize(a.avgMs);
    top.appendChild(label);
    top.appendChild(avg);
    const bar = document.createElement("div");
    bar.className = "tkFlow__bar";
    const fill = document.createElement("span");
    fill.className = "hue--" + timelineHue(a.state).replace("hue--", "");
    fill.style.width = Math.max(4, Math.round(a.avgMs / maxAvg * 100)) + "%";
    bar.appendChild(fill);
    row.appendChild(top);
    row.appendChild(bar);
    flow.appendChild(row);
  });
}
var anBtn = document.getElementById("analytics-btn");
var anSeq = 0;
var anWindowDays = 30;
var analyticsArchiveCache = {};
var pricingTables = {};
async function fetchPricing(repo) {
  if (!repo) return null;
  const hit = pricingTables[repo];
  if (hit && (hit.table || Date.now() - hit.at < ARCHIVE_TTL_MS)) return hit.table;
  const parsed = await fetchJson(`https://raw.githubusercontent.com/${repo}/HEAD/data/model-pricing.json`).then((d) => parseModelPricing(d)).catch(() => null);
  pricingTables[repo] = { table: parsed ?? null, at: Date.now() };
  return pricingTables[repo].table;
}
var vendorTiersCache;
async function fetchVendorTiers() {
  const hit = vendorTiersCache;
  if (hit && (hit.config || Date.now() - hit.at < ARCHIVE_TTL_MS)) return hit.config;
  const parsed = await fetchJson("./data/vendor-subscriptions.json").then((d) => planFit.parseVendorTiers(d)).catch(() => null);
  vendorTiersCache = { config: parsed, at: Date.now() };
  return vendorTiersCache.config;
}
function anWindowLabel(days) {
  if (days == null) return "all-time";
  if (days === 1) return "24h";
  return days + "d";
}
async function fetchFactoryBundle(idx, nowMs, windowDays = anWindowDays) {
  const f = factories[idx];
  const snap = await loadFactory(idx).catch(() => null);
  const repo = snap?.repo ?? "";
  let tMap = tokensStreams[f.id] ?? null;
  if (!tMap && repo) {
    tMap = await fetchJson(`https://raw.githubusercontent.com/${repo}/factory-data/data/${f.tokensAsset}`).then((d) => {
      const m = d;
      tokensStreams[f.id] = m;
      return m;
    }).catch(() => null);
  }
  const cacheKey = f.id + ":" + (windowDays != null && windowDays <= 30 ? "30" : "all");
  let arch = analyticsArchiveCache[cacheKey] ?? null;
  if ((!arch || Date.now() - arch.at >= ARCHIVE_TTL_MS) && repo) {
    const sinceClause = windowDays != null && windowDays <= 30 ? ` merged:>${new Date(Date.now() - 30 * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10)}` : "";
    const q = "https://api.github.com/search/issues?q=" + encodeURIComponent(
      `repo:${repo} is:pr is:merged ${qualifyAll("author", f.machineAuthors)}${sinceClause}`
    ) + "&per_page=100";
    const parsed = await fetchJson(q).then((j) => mergedArchiveFromSearch(j, 100)).catch(() => null);
    arch = parsed ? { total: parsed.total, items: parsed.items, at: Date.now() } : { total: null, items: null, at: Date.now() };
    analyticsArchiveCache[cacheKey] = arch;
  }
  const mergedCards = snap?.lanes?.merged_recent ?? [];
  const pricing = await fetchPricing(repo);
  const overview = computeRepoOverview(tMap, arch?.items ?? null, mergedCards, nowMs, windowDays, pricing);
  return { factory: f, snap, tokensMap: tMap, archive: arch, overview, pricing };
}
function anChip(k, v, tip) {
  const chip = document.createElement("div");
  chip.className = "laneAvg__chip";
  if (tip) chip.title = tip;
  const kk = document.createElement("span");
  kk.className = "laneAvg__k";
  kk.textContent = k;
  const vv = document.createElement("span");
  vv.className = "laneAvg__v";
  vv.textContent = v;
  chip.appendChild(kk);
  chip.appendChild(vv);
  return chip;
}
function anKpi(k, v, sub) {
  const box = document.createElement("div");
  box.className = "anKpi";
  const kk = document.createElement("span");
  kk.className = "anKpi__k";
  kk.textContent = k;
  const vv = document.createElement("span");
  vv.className = "anKpi__v";
  vv.textContent = v;
  box.appendChild(kk);
  box.appendChild(vv);
  if (sub) {
    const ss = document.createElement("span");
    ss.className = "anKpi__s";
    ss.textContent = sub;
    box.appendChild(ss);
  }
  return box;
}
async function openAnalytics() {
  const seq = ++anSeq;
  document.getElementById("lane-view").hidden = true;
  document.getElementById("ticket-view").hidden = true;
  document.getElementById("bottleneck-view").hidden = true;
  const anView = document.getElementById("analytics-view");
  if (!anView) return;
  anView.hidden = false;
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  modal.querySelector(".phaseModal__close")?.focus();
  const summaryEl = document.getElementById("an-summary");
  const globalBox = document.getElementById("an-global");
  const tokChart = document.getElementById("an-tokens-chart");
  const leadChart = document.getElementById("an-lead-chart");
  const reposBox = document.getElementById("an-repos");
  const tokLabel = document.getElementById("an-tokens-label");
  const leadLabel = document.getElementById("an-lead-label");
  const reposLabel = document.getElementById("an-repos-label");
  const winLabel = anWindowLabel(anWindowDays);
  if (tokLabel) tokLabel.textContent = "Token spend & leg breakdown \xB7 pay-as-you-go $ \xB7 by repository (" + winLabel + ")";
  if (leadLabel) leadLabel.textContent = "PR lead time (median \xB7 average \xB7 P90 \xB7 range) \xB7 " + winLabel;
  if (reposLabel) reposLabel.textContent = "Repository cards \xB7 throughput, sparkline & per-leg tokens (" + winLabel + ")";
  summaryEl.textContent = "Loading token streams and " + winLabel + " merged PR history across " + factories.length + " repositories\u2026";
  globalBox.innerHTML = "";
  tokChart.innerHTML = "";
  leadChart.innerHTML = "";
  reposBox.innerHTML = "";
  const nowMs = Date.now();
  const [bundles, subCfg] = await Promise.all([
    Promise.all(factories.map((_, idx) => fetchFactoryBundle(idx, nowMs, anWindowDays))),
    fetchVendorTiers()
  ]);
  if (seq !== anSeq || modal.hidden || anView.hidden) return;
  const grandTotalTokens = bundles.reduce((s, b) => s + b.overview.totalTokens, 0);
  const grandRead = bundles.reduce((s, b) => s + (b.overview.tokens?.read ?? 0), 0);
  const grandWrite = bundles.reduce((s, b) => s + (b.overview.tokens?.write ?? 0), 0);
  const grandLegs = bundles.reduce((s, b) => s + (b.overview.tokens?.legs ?? 0), 0);
  const grandMerged = bundles.reduce((s, b) => s + b.overview.merged30d, 0);
  const costBundles = bundles.filter((b) => b.overview.costUsd != null);
  const grandCostUsd = costBundles.length ? costBundles.reduce((s, b) => s + (b.overview.costUsd ?? 0), 0) : null;
  const grandPricedLegs = costBundles.reduce((s, b) => s + b.overview.pricedLegs, 0);
  const allMedians = bundles.map((b) => b.overview.medianLeadMs).filter((v) => v != null && v > 0);
  const overallMedLead = allMedians.length ? medianMs(allMedians) : null;
  summaryEl.textContent = factories.length + " repositories \xB7 " + fmtTokens(grandTotalTokens) + " total tokens across " + grandLegs + " agent legs \xB7 " + grandMerged + " PRs merged (" + winLabel + ")" + (grandCostUsd != null ? " \xB7 \u03A3" + fmtUsd(grandCostUsd) + " pay-as-you-go" : "");
  globalBox.appendChild(anChip("total tokens (" + winLabel + ")", fmtTokens(grandTotalTokens), "Read + Write across published agents-tokens.json streams in window"));
  globalBox.appendChild(anChip("read / write", "R " + fmtTokens(grandRead) + " \xB7 W " + fmtTokens(grandWrite), "Read = prompt + cacheRead, Write = completion"));
  globalBox.appendChild(anChip(
    "\u03A3$ pay-as-you-go (" + winLabel + ")",
    grandCostUsd != null ? fmtUsd(grandCostUsd) : "\u2014",
    "list prices \xD7 tokens \xB7 cacheRead priced per model-pricing.json" + (grandPricedLegs ? " \u2014 " + grandPricedLegs + " priced legs" : "") + "; repos without a pricing table stay tokens-only"
  ));
  globalBox.appendChild(anChip("agent legs (" + winLabel + ")", String(grandLegs), "Total dev / review / rework leg executions recorded in window"));
  globalBox.appendChild(anChip("merged (" + winLabel + ")", grandMerged + " PRs", "Merged machine PRs in window across all repositories"));
  globalBox.appendChild(anChip("median PR lead", overallMedLead != null ? humanize(overallMedLead) : "\u2014", "Median actual PR lead time (created \u2192 merged)"));
  const maxRepoTok = Math.max(1, ...bundles.map((b) => b.overview.totalTokens));
  bundles.forEach((b) => {
    const ov = b.overview;
    const row = document.createElement("div");
    row.className = "anBarRow";
    const top = document.createElement("div");
    top.className = "anBarRow__top";
    const name = document.createElement("span");
    name.className = "anBarRow__name";
    const dot = document.createElement("span");
    dot.className = "board__selectDot";
    dot.style.background = b.factory.accent;
    name.appendChild(dot);
    const nameTxt = document.createElement("span");
    nameTxt.textContent = b.factory.name;
    name.appendChild(nameTxt);
    const meta = document.createElement("span");
    meta.className = "anBarRow__meta";
    meta.textContent = ov.tokens ? "R " + fmtTokens(ov.tokens.read) + " \xB7 W " + fmtTokens(ov.tokens.write) + " \xB7 " + ov.tokens.legs + " legs" + (ov.costUsd != null && ov.pricedLegs < ov.tokens.legs ? " \xB7 priced " + ov.pricedLegs + "/" + ov.tokens.legs + " legs" : "") + (ov.medianTokensPerPr != null ? " \xB7 med/item " + fmtTokens(Math.round(ov.medianTokensPerPr)) : "") + (ov.avgTokensPerPr != null ? " \xB7 avg/item " + fmtTokens(Math.round(ov.avgTokensPerPr)) : "") : "No token stream published yet";
    const right = document.createElement("span");
    right.className = "anBarRow__right";
    right.textContent = ov.totalTokens ? fmtTokens(ov.totalTokens) + (ov.costUsd != null ? " \xB7 " + fmtUsd(ov.costUsd) : "") : "\u2014";
    top.appendChild(name);
    top.appendChild(meta);
    top.appendChild(right);
    row.appendChild(top);
    const stack = document.createElement("div");
    stack.className = "anStack";
    stack.style.width = ov.totalTokens ? Math.max(6, Math.round(ov.totalTokens / maxRepoTok * 100)) + "%" : "100%";
    ov.byLeg.forEach((lg) => {
      const seg = document.createElement("span");
      seg.className = "anStack__seg hue--" + lg.leg;
      seg.style.flexGrow = String(Math.max(1, Math.round(lg.total / 1e3)));
      seg.title = lg.leg + ": " + fmtTokens(lg.total) + " (" + lg.legs + " legs \xB7 R " + fmtTokens(lg.read) + " / W " + fmtTokens(lg.write) + ")";
      stack.appendChild(seg);
    });
    row.appendChild(stack);
    if (ov.byLeg.length) {
      const legLine = document.createElement("div");
      legLine.className = "anLegend";
      ov.byLeg.forEach((lg) => {
        const item = document.createElement("span");
        item.className = "anLegend__item";
        const d = document.createElement("span");
        d.className = "anLegend__dot hue--" + lg.leg;
        const txt = document.createElement("span");
        const pct = ov.totalTokens ? Math.round(lg.total / ov.totalTokens * 100) : 0;
        txt.textContent = lg.leg + " " + fmtTokens(lg.total) + (lg.costUsd != null ? " \xB7 " + fmtUsd(lg.costUsd) : "") + " (" + pct + "% \xB7 \xD7" + lg.legs + ")";
        item.appendChild(d);
        item.appendChild(txt);
        legLine.appendChild(item);
      });
      row.appendChild(legLine);
    }
    tokChart.appendChild(row);
  });
  const maxLead = Math.max(
    1,
    ...bundles.flatMap((b) => [b.overview.medianLeadMs ?? 0, b.overview.avgLeadMs ?? 0, b.overview.p90LeadMs ?? 0])
  );
  bundles.forEach((b) => {
    const ov = b.overview;
    const row = document.createElement("div");
    row.className = "anBarRow";
    const top = document.createElement("div");
    top.className = "anBarRow__top";
    const name = document.createElement("span");
    name.className = "anBarRow__name";
    const dot = document.createElement("span");
    dot.className = "board__selectDot";
    dot.style.background = b.factory.accent;
    name.appendChild(dot);
    const nameTxt = document.createElement("span");
    nameTxt.textContent = b.factory.name;
    name.appendChild(nameTxt);
    const meta = document.createElement("span");
    meta.className = "anBarRow__meta";
    meta.textContent = ov.merged30d ? ov.merged30d + " PRs (" + winLabel + ") \xB7 " + ov.perDay30d.toFixed(1) + "/day" + (ov.minLeadMs != null && ov.maxLeadMs != null ? " \xB7 range " + humanize(ov.minLeadMs) + " \u2192 " + humanize(ov.maxLeadMs) : "") : "No merged PRs with timestamps in " + winLabel + " window";
    const right = document.createElement("span");
    right.className = "anBarRow__right";
    right.textContent = ov.medianLeadMs != null ? "med " + humanize(ov.medianLeadMs) : "\u2014";
    top.appendChild(name);
    top.appendChild(meta);
    top.appendChild(right);
    row.appendChild(top);
    const bars = document.createElement("div");
    bars.className = "anLeadBars";
    const lines = [
      ["Median", ov.medianLeadMs, "is-med"],
      ["Average", ov.avgLeadMs, "is-avg"],
      ["P90", ov.p90LeadMs, "is-p90"]
    ];
    lines.forEach(([lbl, val, cls]) => {
      const line = document.createElement("div");
      line.className = "anLeadLine";
      const lEl = document.createElement("span");
      lEl.className = "anLeadLine__lbl";
      lEl.textContent = lbl;
      const track = document.createElement("div");
      track.className = "anLeadLine__track";
      const fill = document.createElement("span");
      fill.className = "anLeadLine__fill " + cls;
      fill.style.width = val != null && val > 0 ? Math.max(3, Math.round(val / maxLead * 100)) + "%" : "0%";
      track.appendChild(fill);
      const vEl = document.createElement("span");
      vEl.className = "anLeadLine__val";
      vEl.textContent = val != null ? humanize(val) : "\u2014";
      line.appendChild(lEl);
      line.appendChild(track);
      line.appendChild(vEl);
      bars.appendChild(line);
    });
    row.appendChild(bars);
    leadChart.appendChild(row);
  });
  bundles.forEach((b) => {
    const ov = b.overview;
    const card = document.createElement("div");
    card.className = "anCard";
    const head = document.createElement("div");
    head.className = "anCard__head";
    const dot = document.createElement("span");
    dot.className = "board__selectDot";
    dot.style.background = b.factory.accent;
    const title = document.createElement("h3");
    title.className = "anCard__title";
    title.textContent = b.factory.name;
    const sub = document.createElement("span");
    sub.className = "anCard__sub";
    sub.textContent = ov.merged30d + " merged \xB7 " + winLabel;
    head.appendChild(dot);
    head.appendChild(title);
    head.appendChild(sub);
    card.appendChild(head);
    const kpis = document.createElement("div");
    kpis.className = "anCard__kpis";
    kpis.appendChild(anKpi("Total Tokens", ov.totalTokens ? fmtTokens(ov.totalTokens) : "\u2014", ov.tokens ? "R " + fmtTokens(ov.tokens.read) + " / W " + fmtTokens(ov.tokens.write) : "no stream"));
    kpis.appendChild(anKpi(
      "\u03A3$ Pay-as-you-go",
      ov.costUsd != null ? fmtUsd(ov.costUsd) : "\u2014",
      ov.costUsd != null ? (ov.tokens && ov.pricedLegs < ov.tokens.legs ? "priced " + ov.pricedLegs + "/" + ov.tokens.legs + " legs" : "all " + ov.pricedLegs + " legs priced") + " \xB7 list prices \xD7 tokens" : "tokens-only \u2014 no priced legs in window"
    ));
    kpis.appendChild(anKpi("Tokens / Item", ov.medianTokensPerPr != null ? fmtTokens(Math.round(ov.medianTokensPerPr)) + " med" : "\u2014", ov.avgTokensPerPr != null ? "avg " + fmtTokens(Math.round(ov.avgTokensPerPr)) + " (" + ov.prItemsCount + " items)" : "\u2014"));
    kpis.appendChild(anKpi("PR Lead (Med)", ov.medianLeadMs != null ? humanize(ov.medianLeadMs) : "\u2014", ov.avgLeadMs != null ? "avg " + humanize(ov.avgLeadMs) : "\u2014"));
    kpis.appendChild(anKpi("PR Lead (P90)", ov.p90LeadMs != null ? humanize(ov.p90LeadMs) : "\u2014", ov.minLeadMs != null && ov.maxLeadMs != null ? humanize(ov.minLeadMs) + " .. " + humanize(ov.maxLeadMs) : "\u2014"));
    card.appendChild(kpis);
    const maxD = Math.max(1, ...ov.dailyMerges.map((d) => d.n));
    const sparkWrap = document.createElement("div");
    const spark = document.createElement("div");
    spark.className = "arcSpark";
    spark.style.minWidth = "0";
    spark.style.height = "38px";
    ov.dailyMerges.forEach((d) => {
      const bar = document.createElement("span");
      bar.className = "arcSpark__bar";
      bar.style.height = d.n ? Math.max(10, Math.round(d.n / maxD * 100)) + "%" : "2px";
      bar.title = d.date + " \xB7 " + d.n + " merge" + (d.n === 1 ? "" : "s");
      spark.appendChild(bar);
    });
    const axis = document.createElement("div");
    axis.className = "arcSpark__axis";
    axis.innerHTML = "<span>" + ov.dailyMerges[0].date + "</span><span>" + ov.perDay30d.toFixed(1) + " PRs/day</span><span>" + ov.dailyMerges[ov.dailyMerges.length - 1].date + "</span>";
    sparkWrap.appendChild(spark);
    sparkWrap.appendChild(axis);
    card.appendChild(sparkWrap);
    reposBox.appendChild(card);
  });
  const subBody = document.getElementById("an-sub-body");
  if (subBody) renderSubFit(subBody, bundles, subCfg, nowMs, anWindowDays, winLabel);
}
function subFmtInt(n) {
  if (!Number.isFinite(n)) return "\u2014";
  if (n > 0 && n < 1) return "<1";
  return Math.round(n).toLocaleString("en-US");
}
function subFmtTs(ms) {
  return ms != null ? new Date(ms).toISOString().slice(0, 16) + "Z" : "\u2014";
}
function subEstMark(title) {
  const s = document.createElement("span");
  s.className = "anSubFit__est";
  s.textContent = "*";
  s.title = title;
  return s;
}
function subEstTitle(t) {
  const fields = Object.keys(t.estimatedFields).filter((k) => k.indexOf("cap") !== -1).map((k) => k + ": " + t.estimatedFields[k]).join(" | ");
  return fields || "cap estimated \u2014 vendor publishes no number";
}
function subVerdictText(t) {
  let v = t.soloFits ? "solo fits" : "needs k=" + t.k + " parallel subs (" + t.binding + ")";
  if (!t.soloFits && t.breachedWindows > 0) {
    v += " \xB7 solo throttles in " + t.breachedWindows + " fixed 5h window" + (t.breachedWindows === 1 ? "" : "s");
    if (t.breachedWeeks > 0) v += " + " + t.breachedWeeks + " breached week" + (t.breachedWeeks === 1 ? "" : "s");
  }
  if (t.capsEstimated) v += " \xB7 CAPS ESTIMATED (unpublished)";
  if (t.vendor === "moonshot" && t.monthlyCap == null) v += " \xB7 monthly pool undisclosed \u2014 monthly fit unverifiable";
  return v;
}
function subPoolLine(pool, winLabel) {
  const unit = pool.unit === "requests" ? "req" : "cr";
  return pool.vendor + " \u2014 unit: " + pool.unit + " \xB7 \u03A3 " + subFmtInt(pool.total) + " " + unit + " in " + winLabel + " \xB7 sliding-5h peak " + subFmtInt(pool.slidingPeak5h) + " " + unit + " @ " + subFmtTs(pool.slidingPeakStartTs) + " \xB7 peak week " + (pool.peakWeekName ?? "\u2014") + ": " + subFmtInt(pool.peakWeek) + " " + unit;
}
function subFitTable(pool) {
  const table = document.createElement("table");
  table.className = "anSubFit__table";
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  ["tier", "$/mo", "cap/5h", "cap/week", "solo fits?", "naive k", "FEFO k", "cover $/mo", "verdict (EXPERIMENTAL)"].forEach((h) => {
    const th = document.createElement("th");
    th.textContent = h;
    th.scope = "col";
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const t of pool.tiers) {
    const tr = document.createElement("tr");
    const fefoTxt = t.fefo.k != null ? String(t.fefo.k) : "unresolved (" + t.fefo.overCapRows + " over-cap legs)";
    const cells = [
      [t.vendor + " " + t.plan + " " + t.name, t.capsEstimated],
      [fmtUsd(t.monthlyPrice)],
      [t.per5hCap != null ? subFmtInt(t.per5hCap) : "\u2014", t.capsEstimated && t.per5hCap != null],
      [t.weeklyCap != null ? subFmtInt(t.weeklyCap) : "\u2014", t.capsEstimated && t.weeklyCap != null],
      [t.soloFits ? "yes" : "no"],
      [String(t.k)],
      [fefoTxt, t.capsEstimated && t.fefo.k != null],
      [fmtUsd(t.coverUsd) + "/mo", t.capsEstimated],
      [subVerdictText(t)]
    ];
    for (const [txt, est] of cells) {
      const td = document.createElement("td");
      td.textContent = txt;
      if (est) td.appendChild(subEstMark(subEstTitle(t)));
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}
function subBestBlock(pool, part, paygoRunRate, leversOn) {
  const box = document.createElement("div");
  box.className = "anSubFit__best";
  const head = document.createElement("p");
  head.className = "anSubFit__bestHead";
  head.textContent = "Best cover: " + part.tier + " \u2014 " + fmtUsd(part.price) + "/mo";
  box.appendChild(head);
  const tier = pool.tiers.find((t) => t.plan + " " + t.name === part.tier);
  const step = document.createElement("p");
  step.className = "anSubFit__steps";
  const naiveUsd = part.naiveK * part.price;
  let line = "naive k=" + part.naiveK + " \u2192 " + fmtUsd(naiveUsd) + "/mo";
  if (part.fitted === "fefo") {
    line += " \xB7 FEFO k=" + part.k + " \u2192 " + fmtUsd(part.costUsd) + "/mo";
  } else {
    line += " \xB7 FEFO infeasible (" + (tier && tier.fefo.overCapRows ? tier.fefo.overCapRows : 0) + " over-cap legs)";
  }
  line += " \xB7 paygo now" + (paygoRunRate != null ? " \u2248 " + fmtUsd(paygoRunRate) + "/30d" : " $ unavailable (no pricing table)");
  if (leversOn) {
    step.appendChild(subEstMark("promo-adjusted figures (EST) \u2014 documented vendor promos, boundary semantics approximated"));
  }
  step.appendChild(document.createTextNode(line));
  box.appendChild(step);
  if (part.fitted === "fefo") {
    const why = document.createElement("p");
    why.className = "anSubFit__why";
    if (part.k > 1 && part.fefo.breachesAtLowerK != null) {
      why.textContent = "FEFO: at k=" + (part.k - 1) + " the drain breaches " + part.fefo.breachesAtLowerK + "\xD7 (first @ " + part.fefo.firstBreachAtLowerTs + ") \u2014 the extra account is real; all " + part.k + " accounts first in use together @ " + part.fefo.fullActivationTs;
    } else {
      why.textContent = "FEFO: a single account covers the window (zero breaches; drain @ " + part.fefo.fullActivationTs + ")";
    }
    box.appendChild(why);
  } else if (tier && tier.fefo.overCapRows) {
    const capTxt = tier.per5hCap != null ? subFmtInt(tier.per5hCap) + " " + (pool.unit === "requests" ? "req" : "cr") : "per-5h";
    const why = document.createElement("p");
    why.className = "anSubFit__why";
    why.textContent = "FEFO cannot drain this tier: " + tier.fefo.overCapRows + " legs exceed the " + capTxt + " 5h cap (max single leg " + subFmtInt(tier.fefo.maxSingleRow) + ") \u2014 legs cannot be split mid-window.";
    box.appendChild(why);
  }
  return box;
}
function subRepoBlock(b, fit, rows, windowDays, winLabel) {
  const box = document.createElement("div");
  box.className = "anSubFit__repo";
  const head = document.createElement("div");
  head.className = "anSubFit__repoHead";
  const dot = document.createElement("span");
  dot.className = "board__selectDot";
  dot.style.background = b.factory.accent;
  const name = document.createElement("span");
  name.className = "anSubFit__repoName";
  name.textContent = b.factory.name;
  const paygoUsd = b.overview.costUsd;
  const days = windowDays ?? planFit.spanDays(rows);
  const paygoRunRate = paygoUsd != null && days ? paygoUsd * 30 / days : null;
  const leversOn = fit.cheapestCombo.levers.offpeak || fit.cheapestCombo.levers.flash;
  const tag = document.createElement("span");
  tag.className = "anSubFit__repoTag";
  const leverTags = [
    fit.cheapestCombo.levers.offpeak ? "off-peak" : null,
    fit.cheapestCombo.levers.flash ? "flash" : null
  ].filter(Boolean);
  tag.textContent = "EXPERIMENTAL plan fit \xB7 " + winLabel + (leversOn ? " \xB7 EST levers: " + leverTags.join(" + ") : "");
  head.appendChild(dot);
  head.appendChild(name);
  head.appendChild(tag);
  box.appendChild(head);
  for (const pool of fit.pools) {
    const line = document.createElement("p");
    line.className = "anSubFit__demand";
    line.textContent = subPoolLine(pool, winLabel);
    box.appendChild(line);
    const part = fit.cheapestCombo.parts.find((p) => p.vendor === pool.vendor);
    if (part) box.appendChild(subBestBlock(pool, part, paygoRunRate, leversOn));
    const det = document.createElement("details");
    det.className = "anSubFit__all";
    const sum = document.createElement("summary");
    sum.textContent = "all tiers (naive + FEFO per tier)";
    det.appendChild(sum);
    det.appendChild(subFitTable(pool));
    box.appendChild(det);
  }
  const cover = fit.cheapestCombo;
  const partsLabel = cover.parts.map((p) => p.k + "\xD7 " + p.tier + " (" + fmtUsd(p.costUsd) + "/mo" + (p.estimated ? " *" : "") + (p.fitted === "fefo" ? " \xB7 FEFO" : " \xB7 lower bound") + ")").join(" + ");
  const runRate = paygoRunRate;
  const ratio = runRate ? cover.totalUsd / runRate : null;
  const tco = document.createElement("p");
  tco.className = "anSubFit__tco";
  const cheaper = runRate != null && cover.totalUsd < runRate;
  if (cheaper) tco.classList.add("is-cheaper");
  tco.textContent = "TCO (experimental): pay-as-you-go " + (paygoUsd != null ? fmtUsd(paygoUsd) + " for " + winLabel + (runRate != null ? " \u2248 " + fmtUsd(runRate) + "/30d run-rate" : "") : "unavailable for this repo (no pricing table)") + " vs FEFO cover " + partsLabel + " = " + fmtUsd(cover.totalUsd) + "/mo" + (ratio != null ? " \u2014 " + ratio.toFixed(2) + "\xD7 the paygo run-rate" : "") + " (a subscription is a ceiling, not a meter).";
  if (cheaper) {
    const tag2 = document.createElement("span");
    tag2.className = "anSubFit__tag";
    tag2.textContent = "cheaper than pay-go";
    tco.appendChild(tag2);
  }
  box.appendChild(tco);
  return box;
}
var subLeverOffpeak = false;
var subLeverFlash = false;
var SUB_LEVER_LABELS = {
  offpeak: "off-peak \u221250% (outside Mon-Fri 06:00-10:00 UTC)",
  flash: "flash half-rate (limited-time)"
};
var subFitLast = null;
function renderSubFit(body, bundles, cfg, nowMs, windowDays, winLabel) {
  body.hidden = false;
  body.innerHTML = "";
  if (cfg) subFitLast = { body, bundles, cfg, nowMs, windowDays, winLabel };
  const head = document.createElement("p");
  head.className = "anSubFit__note";
  head.textContent = "EXPERIMENTAL \u2014 subscription plan fit from published vendor quota rules, computed on the same in-window tokens as the pay-as-you-go $ above (" + winLabel + "). Not a bill; every figure below is an estimate. Cover = FEFO drain (accounts consumed first-in-first-out, overflow to the next) \u2014 the naive k stays as the lower bound.";
  body.appendChild(head);
  if (!cfg) {
    const p = document.createElement("p");
    p.className = "anSubFit__empty";
    p.textContent = "Vendor tier config unavailable (data/vendor-subscriptions.json missing or malformed) \u2014 the subscriptions view stays disabled rather than inventing tiers.";
    body.appendChild(p);
    return;
  }
  const toggles = document.createElement("div");
  toggles.className = "anSubFit__toggles";
  [["offpeak", subLeverOffpeak], ["flash", subLeverFlash]].forEach(([key, checked]) => {
    const toggle = document.createElement("label");
    toggle.className = "anSubFit__toggle";
    const cbx = document.createElement("input");
    cbx.type = "checkbox";
    cbx.className = "anSubFit__switch";
    cbx.checked = checked;
    cbx.setAttribute("aria-label", SUB_LEVER_LABELS[key] + " (EST)");
    cbx.addEventListener("change", () => {
      if (key === "offpeak") subLeverOffpeak = cbx.checked;
      else subLeverFlash = cbx.checked;
      if (subFitLast) renderSubFit(subFitLast.body, subFitLast.bundles, subFitLast.cfg, subFitLast.nowMs, subFitLast.windowDays, subFitLast.winLabel);
    });
    const track = document.createElement("span");
    track.className = "anSubFit__track";
    track.setAttribute("aria-hidden", "true");
    const knob = document.createElement("span");
    knob.className = "anSubFit__knob";
    track.appendChild(knob);
    const toggleTxt = document.createElement("span");
    toggleTxt.className = "anSubFit__toggleTxt";
    toggleTxt.textContent = SUB_LEVER_LABELS[key] + " (EST)";
    toggle.appendChild(cbx);
    toggle.appendChild(track);
    toggle.appendChild(toggleTxt);
    toggles.appendChild(toggle);
  });
  body.appendChild(toggles);
  const cutoffMs = windowDays != null && windowDays > 0 ? nowMs - windowDays * 864e5 : null;
  let rendered = 0;
  for (const b of bundles) {
    const rows = planFit.filterRowsByCutoff(
      Object.values(b.tokensMap ?? {}).flatMap((r) => Array.isArray(r) ? r : []),
      cutoffMs
    );
    if (!rows.length) continue;
    const fit = planFit.planFit(rows, cfg, void 0, { offpeak: subLeverOffpeak, flash: subLeverFlash });
    if (!fit.pools.length) continue;
    rendered += 1;
    body.appendChild(subRepoBlock(b, fit, rows, windowDays, winLabel));
  }
  if (!rendered) {
    const p = document.createElement("p");
    p.className = "anSubFit__empty";
    p.textContent = "No repository draws on a subscription-covered vendor pool (z.ai glm-* / Kimi Code kimi-*) in this period \u2014 nothing to fit, everything stays tokens-only.";
    body.appendChild(p);
  }
  const foot = document.createElement("p");
  foot.className = "anSubFit__foot";
  foot.textContent = "* estimated input \u2014 vendor publishes no cap (conservative low end of the removed legacy range; Kimi monthly pool undisclosed, not enforced). Sliding-5h peaks approximate the vendors' rolling 5h clocks (window-alignment \xB15h); " + (subLeverOffpeak || subLeverFlash ? "EST levers ON: " + [subLeverFlash ? "flash half-rate coefficients (until 2026-12-24)" : null, subLeverOffpeak ? "off-peak \u221250% outside Mon-Fri 06:00-10:00 UTC" : null].filter(Boolean).join(" + ") + " applied \u2014 boundary semantics approximated, EST numbers, not quoted rates;" : "levers OFF \u2192 conservative ceilings (toggles above for the EST promo-adjusted view);") + " legacy rows without a requests counter understate Kimi demand. naive k = parallel-sub lower bound (k\xB7cap \u2265 every sliding-5h and weekly peak, no leg-packing); FEFO k = minimal zero-breach account count under the factory's first-in-first-out drain (verify: differential-tested identical against the offline plan_fit analyzer). ToS / account-pooling constraints unaudited. Quota facts as of " + cfg.asOf + " \u2014 sources ride with data/vendor-subscriptions.json.";
  body.appendChild(foot);
}
function setActive(i) {
  activeIdx = i;
  const f = factories[i];
  selectBtnName.textContent = f.name;
  selectBtnDot.style.background = f.accent;
  selectBtnDot.style.boxShadow = "0 0 6px " + f.accent;
  closeFactoryMenu();
  document.documentElement.style.setProperty("--factory-accent", f.accent);
  loadLine.textContent = "Loading " + f.name + " state\u2026";
  loadFactory(i).then((json) => {
    st = json;
    loadLine.hidden = true;
    updateStatus();
    draw();
    renderMobileLanes();
    loadLedger();
  }).catch((err) => {
    loadLine.textContent = "Failed to load " + f.name + " state (" + err.message + ")";
  });
}
function renderFactoryList() {
  const matches = filterFactories(factories, selectSearch.value);
  if (selectHighlight >= matches.length) selectHighlight = Math.max(0, matches.length - 1);
  selectList.innerHTML = "";
  matches.forEach((f, pos) => {
    const realIdx = factories.indexOf(f);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "board__selectOpt" + (realIdx === activeIdx ? " is-active" : "") + (pos === selectHighlight ? " is-hl" : "");
    btn.dataset.factory = String(realIdx);
    const dot = document.createElement("span");
    dot.className = "board__selectDot";
    dot.style.background = factories[realIdx].accent;
    btn.appendChild(dot);
    const name = document.createElement("span");
    name.className = "board__selectName";
    name.textContent = f.name;
    btn.appendChild(name);
    if (realIdx === activeIdx) {
      const mark = document.createElement("span");
      mark.className = "board__selectMark";
      mark.appendChild(icon("dot"));
      const markTxt = document.createElement("span");
      markTxt.textContent = "live";
      mark.appendChild(markTxt);
      btn.appendChild(mark);
    }
    btn.addEventListener("click", () => setActive(realIdx));
    btn.addEventListener("mouseenter", () => {
      selectHighlight = pos;
      selectList.querySelectorAll(".board__selectOpt").forEach((o) => o.classList.remove("is-hl"));
      btn.classList.add("is-hl");
    });
    li.appendChild(btn);
    selectList.appendChild(li);
  });
  if (!matches.length) {
    const li = document.createElement("li");
    li.className = "board__selectEmpty";
    li.textContent = "No repository matches \u201C" + selectSearch.value.trim() + "\u201D";
    selectList.appendChild(li);
  }
}
function openFactoryMenu() {
  selectMenu.hidden = false;
  selectBtn.setAttribute("aria-expanded", "true");
  selectSearch.value = "";
  selectHighlight = activeIdx;
  renderFactoryList();
  selectSearch.focus();
}
function closeFactoryMenu() {
  selectMenu.hidden = true;
  selectBtn.setAttribute("aria-expanded", "false");
}
function moveHighlight(delta) {
  const opts = selectList.querySelectorAll(".board__selectOpt");
  if (!opts.length) return;
  selectHighlight = (selectHighlight + delta + opts.length) % opts.length;
  opts.forEach((o) => o.classList.remove("is-hl"));
  opts[selectHighlight].classList.add("is-hl");
  opts[selectHighlight].scrollIntoView({ block: "nearest" });
}
selectBtn.addEventListener("click", () => selectMenu.hidden ? openFactoryMenu() : closeFactoryMenu());
selectSearch.addEventListener("input", () => {
  selectHighlight = 0;
  renderFactoryList();
});
selectSearch.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowDown") {
    ev.preventDefault();
    moveHighlight(1);
  } else if (ev.key === "ArrowUp") {
    ev.preventDefault();
    moveHighlight(-1);
  } else if (ev.key === "Enter") {
    ev.preventDefault();
    const idx = Number(selectList.querySelector(".board__selectOpt.is-hl")?.dataset.factory ?? NaN);
    if (!Number.isNaN(idx)) setActive(idx);
  } else if (ev.key === "Escape") {
    ev.preventDefault();
    closeFactoryMenu();
    selectBtn.focus();
  }
});
document.addEventListener("click", (ev) => {
  if (!selectMenu.hidden && !tabsBox.contains(ev.target)) closeFactoryMenu();
});
function renderMobileLanes() {
  if (!compact.matches || !st) return;
  mobileLanes.innerHTML = "";
  ALL_LANES.forEach((lane) => {
    const cards = cardsIn(lane.id);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "board__mobileLane";
    btn.textContent = lane.title + " \xB7 " + cards.length;
    btn.addEventListener("click", () => openLane(lane.id));
    li.appendChild(btn);
    mobileLanes.appendChild(li);
  });
}
function closeModal() {
  modal.hidden = true;
  document.body.style.overflow = "";
}
modal.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) closeModal();
});
bnBtn.addEventListener("click", () => {
  if (modal.hidden || document.getElementById("bottleneck-view")?.hidden) openBottlenecks();
  else closeModal();
});
document.getElementById("bn-back").onclick = () => closeModal();
if (anBtn) {
  anBtn.addEventListener("click", () => {
    if (modal.hidden || document.getElementById("analytics-view")?.hidden) openAnalytics();
    else closeModal();
  });
}
var anBack = document.getElementById("an-back");
if (anBack) anBack.onclick = () => closeModal();
var anTimeFilter = document.getElementById("an-time-filter");
if (anTimeFilter) {
  anTimeFilter.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".anTimeBtn");
    if (!btn) return;
    const raw = btn.dataset.days ?? "30";
    anWindowDays = raw === "all" ? null : Math.max(1, parseInt(raw, 10) || 30);
    anTimeFilter.querySelectorAll(".anTimeBtn").forEach((b) => b.classList.toggle("is-active", b === btn));
    openAnalytics();
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.hidden) closeModal();
});
var resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(draw, 120);
});
compact.addEventListener?.("change", () => {
  draw();
  renderMobileLanes();
});
if (document.fonts?.ready) document.fonts.ready.then(draw);
setInterval(() => {
  loadFactory(activeIdx).then(() => {
    updateStatus();
    draw();
    loadLedger();
  }).catch(() => {
  });
}, 6e4);
setActive(0);
