/**
 * Unit tests for js/src/scripts/planFit.js — the EXPERIMENTAL subscriptions
 * (plan fit) math behind the analytics modal's expander.
 *
 * Pure functions, ported lean from audit/fa-reporting-data/plan_fit.py
 * (stdlib reference). These tests pin the MATH (credits, sliding-5h peak,
 * ISO weeks, naive k solver, cheapest combo) with hand-computed numbers, and
 * pin the committed vendor config (data/vendor-subscriptions.json) against
 * schema drift: source URLs + as-of must ride with the data, estimated caps
 * must stay flagged, and no credit coefficients may be invented for models
 * the vendor does not price in credits (kimi-for-coding = requests unit).
 *
 * The module ships to the browser through the esbuild bundle
 * (window.FACTORY_PLAN_FIT) and loads here via loadModule (module.exports).
 */

var assert = globalThis.assert;
var pf = loadModule('js/src/scripts/planFit.js');

function near(actual, expected, msg) {
  if (typeof actual !== 'number' || !Number.isFinite(actual) ||
      Math.abs(actual - expected) > 1e-9) {
    throw new Error((msg ? msg + ': ' : '') +
      'expected ~' + expected + ', got ' + actual);
  }
}

/* ---- fixture mirroring the committed config (small, hand-checkable) ---- */
var CFG_RAW = {
  experimental: true,
  as_of: '2026-12-10',
  requests_coefficient: 1,
  model_quota_multipliers: {
    'glm-5.3-flash': { input: 2.3, cacheRead: 0.56, output: 8 },
    'glm-5.3': { input: 6.9, cacheRead: 1.7, output: 24 },
  },
  tiers: [
    { vendor: 'z.ai', plan: 'GLM Coding Plan', name: 'Lite', monthly_price: 18, units: 'credits',
      per5h_cap: 2000, weekly_cap: 10000, model_scope: ['glm-5.3-flash', 'glm-5.3'],
      source_url: 'https://docs.z.ai/devpack/overview', as_of: '2026-12-10', estimated: false, estimated_fields: {} },
    { vendor: 'z.ai', plan: 'GLM Coding Plan', name: 'Pro', monthly_price: 80, units: 'credits',
      per5h_cap: 12000, weekly_cap: 60000, model_scope: ['glm-5.3-flash', 'glm-5.3'],
      source_url: 'https://docs.z.ai/devpack/overview', as_of: '2026-12-10', estimated: false, estimated_fields: {} },
    { vendor: 'z.ai', plan: 'GLM Coding Plan', name: 'Max', monthly_price: 168, units: 'credits',
      per5h_cap: 28000, weekly_cap: 140000, model_scope: ['glm-5.3-flash', 'glm-5.3'],
      source_url: 'https://docs.z.ai/devpack/overview', as_of: '2026-12-10', estimated: false, estimated_fields: {} },
    { vendor: 'moonshot', plan: 'Kimi Code', name: 'Plus', monthly_price: 19, units: 'requests',
      per5h_cap: 300, weekly_cap: null, monthly_cap: null, model_scope: ['kimi-for-coding'],
      source_url: 'https://www.kimi.com/code/docs/en/kimi-code/membership.html', as_of: '2026-12-10',
      estimated: false, estimated_fields: { per5h_cap: 'UNPUBLISHED. Legacy range low end' } },
    { vendor: 'moonshot', plan: 'Kimi Code', name: 'Pro', monthly_price: 39, units: 'requests',
      per5h_cap: 300, weekly_cap: null, monthly_cap: null, model_scope: ['kimi-for-coding'],
      source_url: 'https://www.kimi.com/code/docs/en/kimi-code/membership.html', as_of: '2026-12-10',
      estimated: false, estimated_fields: { per5h_cap: 'UNPUBLISHED. Legacy range low end' } },
  ],
};
var CFG = pf.parseVendorTiers(CFG_RAW);

suite('factoryPlanFit — committed vendor config sanity (data/vendor-subscriptions.json)', function () {
  var raw = JSON.parse(file_read({ path: 'data/vendor-subscriptions.json' }));
  var cfg = pf.parseVendorTiers(raw);

  test('parses into the full tier set across exactly two disjoint vendor pools', function () {
    assert.ok(cfg, 'committed config must parse');
    assert.equal(cfg.tiers.length, 7, 'tier count');
    var vendors = {};
    cfg.tiers.forEach(function (t) { vendors[t.vendor] = true; });
    assert.deepEqual(Object.keys(vendors).sort(), ['moonshot', 'z.ai']);
  });

  test('every tier and coefficient carries source_url + as_of (facts ride with the data)', function () {
    cfg.tiers.forEach(function (t) {
      assert.ok(t.sourceUrl && t.sourceUrl.indexOf('https://') === 0, t.name + ' needs a source_url');
      assert.ok(t.asOf, t.name + ' needs as_of');
    });
    Object.keys(cfg.multipliers).forEach(function (m) {
      var e = cfg.multipliers[m];
      assert.ok(e.input >= 0 && e.cacheRead >= 0 && e.output >= 0, m + ' coefficients must be non-negative');
    });
    assert.equal(cfg.asOf, '2026-12-10');
    assert.equal(cfg.experimental, true, 'the whole view is experimental — flag must be in the config');
  });

  test('Kimi caps stay flagged ESTIMATED (unpublished); z.ai caps are published', function () {
    cfg.tiers.forEach(function (t) {
      if (t.vendor === 'moonshot') {
        assert.ok(t.capsEstimated, 'Kimi ' + t.name + ' cap is unpublished — must be flagged estimated');
        assert.equal(t.per5hCap, 300, 'Kimi cap = conservative legacy low end');
        assert.equal(t.weeklyCap, null, 'new Kimi plans have no weekly cap');
      } else {
        assert.notOk(t.capsEstimated, 'z.ai ' + t.name + ' caps are published — not estimated');
      }
    });
  });

  test('no invented credit coefficients for the requests-unit vendor (kimi-for-coding)', function () {
    assert.notOk(cfg.multipliers['kimi-for-coding'],
      'kimi-for-coding is billed in requests, not credits — a multiplier here would be an invented price');
    assert.ok(cfg.multipliers['glm-5.3-flash'], 'glm-5.3-flash carries the z.ai credit coefficients');
    near(cfg.multipliers['glm-5.3-flash'].cacheRead, 0.56, 'cacheRead counts at 0.56x (NOT quota-free)');
  });

  test('EST promo lever fields parse (flash half-rate window + off-peak discount)', function () {
    assert.ok(cfg.multipliers['glm-5.3-flash'].promo, 'flash carries the promo coefficient set');
    near(cfg.multipliers['glm-5.3-flash'].promo.input, 1.15);
    near(cfg.multipliers['glm-5.3-flash'].promo.cacheRead, 0.28);
    assert.equal(cfg.multipliers['glm-5.3-flash'].promoFrom, '2026-11-24');
    assert.equal(cfg.multipliers['glm-5.3-flash'].promoUntil, '2026-12-24');
    assert.notOk(cfg.multipliers['glm-5.3'].promo, 'non-promo models carry no coefficient swap');
    assert.ok(cfg.offpeak, 'off-peak discount block parses');
    near(cfg.offpeak.factor, 0.5);
    assert.equal(cfg.offpeak.fromH, 6);
    assert.equal(cfg.offpeak.toH, 10);
    assert.ok(cfg.offpeak.estimated, 'off-peak shape is flagged EST');
    assert.notOk(pf.parseVendorTiers(CFG_RAW).offpeak, 'a config without the block stays promo-off capable (null)');
  });
});

suite('factoryPlanFit — parseVendorTiers robustness', function () {
  test('gross garbage -> null (never invented tiers)', function () {
    assert.equal(pf.parseVendorTiers(null), null);
    assert.equal(pf.parseVendorTiers('nope'), null);
    assert.equal(pf.parseVendorTiers([]), null);
    assert.equal(pf.parseVendorTiers({ tiers: [] }), null);
    assert.equal(pf.parseVendorTiers({ tiers: [{ vendor: 'x' }] }), null);
  });

  test('one broken tier is skipped while valid ones survive', function () {
    var cfg = pf.parseVendorTiers({
      tiers: [
        { vendor: 'z.ai', name: 'bad', model_scope: [] }, // no scope, no price
        { vendor: 'z.ai', plan: 'P', name: 'good', monthly_price: 5, model_scope: ['glm'] },
        { vendor: 'm', plan: 'Q', name: 'negative', monthly_price: -1, model_scope: ['kimi'] },
      ],
    });
    assert.ok(cfg);
    assert.equal(cfg.tiers.length, 1);
    assert.equal(cfg.tiers[0].name, 'good');
  });

  test('bad multiplier entries are skipped; requests_coefficient defaults to the neutral 1.0', function () {
    var cfg = pf.parseVendorTiers({
      model_quota_multipliers: { bad: { input: 'x', output: 1 }, good: { input: 1, output: 2, cacheRead: 3 } },
      tiers: [{ vendor: 'z.ai', plan: 'P', name: 'Lite', monthly_price: 5, model_scope: ['glm'] }],
    });
    assert.deepEqual(Object.keys(cfg.multipliers), ['good']);
    assert.equal(cfg.requestsCoefficient, 1);
    assert.equal(pf.parseVendorTiers({ tiers: CFG_RAW.tiers }).requestsCoefficient, 1,
      'missing requests_coefficient falls back to the neutral default');
  });
});

suite('factoryPlanFit — vendor scoping + per-row quota math', function () {
  var tiers = CFG.tiers;

  test('vendorOf: exact id, prefix match, disjoint pools, honest null for uncovered models', function () {
    assert.equal(pf.vendorOf('glm-5.3-flash', tiers), 'z.ai');
    assert.equal(pf.vendorOf('glm-5.3-flash-plus', tiers), 'z.ai');
    assert.equal(pf.vendorOf('kimi-for-coding', tiers), 'moonshot');
    assert.equal(pf.vendorOf('claude-sonnet', tiers), null);
    assert.equal(pf.vendorOf('', tiers), null);
    assert.equal(pf.vendorOf(null, tiers), null);
  });

  test('rowCredits matches the reference formula on a live-shaped row (cacheRead counts at 0.56x)', function () {
    var row = { prompt: 187709, completion: 20114, cacheRead: 1498560, model: 'glm-5.3-flash' };
    near(pf.rowCredits(row, CFG.multipliers['glm-5.3-flash']),
      (187709 * 2.3 + 1498560 * 0.56 + 20114 * 8) / 10000,
      'credits = (prompt*m_in + cached*m_cached + completion*m_out)/10000');
  });

  test('rows without multipliers stay credits-silent (never an invented coefficient)', function () {
    assert.equal(pf.rowCredits({ prompt: 1, completion: 1, cacheRead: 1 }, null), 0);
    assert.equal(pf.rowCredits({ prompt: 1, completion: 1 }, CFG.multipliers['glm-9.9'] || null), 0);
  });

  test('snake_case cache_read falls back like the paygo math', function () {
    near(pf.rowCredits({ prompt: 0, completion: 0, cache_read: 10000 }, CFG.multipliers['glm-5.3-flash']),
      10000 * 0.56 / 10000, 'cache_read fallback');
  });

  test('rowRequests: legacy rows without a counter contribute 0, coefficient scales', function () {
    assert.equal(pf.rowRequests({ requests: 45 }, 1), 45);
    assert.equal(pf.rowRequests({ requests: null }, 1), 0);
    assert.equal(pf.rowRequests({}, 1), 0);
    assert.equal(pf.rowRequests({ requests: 45 }, 2), 90);
  });
});

suite('factoryPlanFit — windowing (5h + ISO weeks)', function () {
  var H = 3600000;

  test('isoWeekName matches the reference isocalendar (Mon UTC weeks, 53-week years)', function () {
    assert.equal(pf.isoWeekName(Date.UTC(2026, 11, 6)), '2026-W49');
    assert.equal(pf.isoWeekName(Date.UTC(2026, 11, 1)), '2026-W49');
    assert.equal(pf.isoWeekName(Date.UTC(2026, 11, 7)), '2026-W50');
    assert.equal(pf.isoWeekName(Date.UTC(2027, 0, 1)), '2026-W53');
  });

  test('slidingPeak is the exact worst [t, t+5h) span — can exceed the fixed-window peak', function () {
    var t0 = Date.UTC(2026, 11, 6, 8); // 08:00 UTC sits ON the 5h grid (grid anchors at epoch, drifts across days like plan_fit.py)
    var ev = [{ t: t0, v: 100 }, { t: t0 + 4 * H, v: 50 }, { t: t0 + 6 * H, v: 200 }];
    var sp = pf.slidingPeak(ev);
    near(sp.peak, 250, 'window [t0+4h, t0+9h) holds 50+200');
    assert.equal(sp.startTs, t0 + 4 * H, 'peak window starts at the earliest event it covers');
    var fixed = pf.demandStats(ev).fixedWindows;
    var fixedPeak = Math.max.apply(null, Object.keys(fixed).map(function (k) { return fixed[k]; }));
    near(fixedPeak, 200, 'fixed windows split the 150-sum across the 5h boundary');
    assert.ok(sp.peak >= fixedPeak, 'sliding bound is never looser than the fixed-window view');
  });

  test('demandStats buckets on 5h UTC boundaries and finds the peak ISO week', function () {
    var t0 = Date.UTC(2026, 11, 6, 10, 13);
    var ev = [
      { t: t0, v: 300 }, { t: t0 + 1000, v: 28 }, // one 5h window
      { t: Date.UTC(2026, 11, 7, 12), v: 1000 },  // next day = W50
    ];
    var s = pf.demandStats(ev);
    near(s.total, 1328);
    var keys = Object.keys(s.fixedWindows);
    assert.equal(keys.length, 2, 'two distinct 5h windows');
    assert.equal(+keys[0], Math.floor(t0 / pf.WIN5_MS) * pf.WIN5_MS, 'window start aligned to the 5h UTC grid');
    near(s.weeks['2026-W49'], 328);
    near(s.weeks['2026-W50'], 1000);
    assert.equal(s.peakWeekName, '2026-W50');
    near(s.peakWeek, 1000);
  });

  test('empty demand -> zero stats with no peaks (caller stays silent)', function () {
    var s = pf.demandStats([]);
    assert.equal(s.total, 0);
    assert.equal(s.peakWeekName, null);
    assert.equal(s.slidingPeakStartTs, null);
    near(s.slidingPeak5h, 0);
  });
});

suite('factoryPlanFit — naive k solver (k*cap >= every peak, NO leg-packing)', function () {
  var stats = { total: 150000, slidingPeak5h: 25000, peakWeek: 130000, fixedWindows: {}, weeks: {} };

  test('k = max over published caps; the binding constraint string names every cap that ties', function () {
    var lite = CFG.tiers[0], pro = CFG.tiers[1], max = CFG.tiers[2];
    var kLite = pf.naiveK(stats, lite);
    assert.equal(kLite.k, 13, 'ceil(25000/2000)=13 and ceil(130000/10000)=13 tie');
    assert.equal(kLite.binding, '5h sliding peak + weekly peak');
    var kPro = pf.naiveK(stats, pro);
    assert.equal(kPro.k, 3, 'ceil(25000/12000)=3 and ceil(130000/60000)=3');
    assert.equal(kPro.binding, '5h sliding peak + weekly peak');
    var kMax = pf.naiveK(stats, max);
    assert.equal(kMax.k, 1, '25000<=28000 and 130000<=140000 — Max fits solo');
    assert.equal(kMax.binding, '5h sliding peak + weekly peak');
  });

  test('soloFits true only when EVERY published cap clears its peak', function () {
    var lite = pf.solveTier(stats, CFG.tiers[0]);
    var max = pf.solveTier(stats, CFG.tiers[2]);
    assert.notOk(lite.soloFits);
    assert.ok(max.soloFits);
    near(max.coverUsd, 168, 'cover = k * price');
    near(lite.coverUsd, 13 * 18);
  });

  test('a tier with no published cap stays honest: k=1, unverifiable', function () {
    var nk = pf.naiveK(stats, { per5hCap: null, weeklyCap: null, monthlyCap: null });
    assert.equal(nk.k, 1);
    assert.equal(nk.binding, 'no published cap (unverifiable)');
  });

  test('monthly cap binds on the period total when published', function () {
    var nk = pf.naiveK(stats, { per5hCap: null, weeklyCap: null, monthlyCap: 40000 });
    assert.equal(nk.k, 4, 'ceil(150000/40000)');
    assert.equal(nk.binding, 'monthly total');
  });

  test('solo breaches counted per fixed 5h window and per ISO week', function () {
    var t0 = Date.UTC(2026, 11, 6, 8); // on-grid 5h start
    var ev = [
      { t: t0, v: 250 },                     // 5h window over the tiny 200 cap (W49)
      { t: t0 + 6 * 3600000, v: 300 },       // next window over the cap, still W49 (Dec 6)
      { t: t0 + 12 * 3600000, v: 190 },      // under-cap window (W49)
      { t: Date.UTC(2026, 11, 7, 3), v: 90 },// Dec 7 = ISO week W50, total 90 <= 600
    ];
    var tiny = pf.parseVendorTiers({ tiers: [{
      vendor: 'z.ai', plan: 'T', name: 'Tiny', monthly_price: 10, units: 'credits',
      per5h_cap: 200, weekly_cap: 600, model_scope: ['glm'],
    }] }).tiers[0];
    var s = pf.demandStats(ev);
    var verdict = pf.solveTier(s, tiny);
    assert.equal(verdict.breachedWindows, 2, 'two fixed 5h windows above 200');
    assert.equal(verdict.breachedWeeks, 1, 'W49 holds 740 > weekly 600; W50 holds 90');
    assert.equal(verdict.soloFits, false);
    assert.equal(verdict.k, 2, 'sliding 5h peak 300 -> ceil(300/200); weekly 740 -> ceil(740/600) tie');
    assert.equal(verdict.binding, '5h sliding peak + weekly peak');
    var max = pf.solveTier(s, CFG.tiers[2]);
    assert.equal(max.breachedWindows, 0);
    assert.ok(max.soloFits);
  });
});

suite('factoryPlanFit — FEFO drain (factory-realistic account consumption)', function () {
  var H = 3600000;
  var iso = function (ms) { return new Date(ms).toISOString().slice(0, 16) + 'Z'; };
  var T = { per5hCap: 100, weeklyCap: null, monthlyCap: null };
  var TW = { per5hCap: 100, weeklyCap: 150, monthlyCap: null };

  function ev(offsetsVals, t0) {
    t0 = t0 || Date.UTC(2026, 11, 6, 8); // on-grid 5h start
    return offsetsVals.map(function (ov) { return { t: t0 + ov[0], v: ov[1] }; });
  }

  test('drain order: overflow reaches account 2 only when account 1 cannot take it', function () {
    var events = ev([[0, 60], [1 * H, 60], [2 * H, 60]]);
    var sim2 = pf.fefoSimulate(events, T, 2);
    assert.equal(sim2.breaches, 1, 'k=2: FEFO puts row2 on account 2, so row3 fits neither (60+60 each)');
    assert.equal(sim2.firstBreachTs, events[2].t);
    var sim3 = pf.fefoSimulate(events, T, 3);
    assert.equal(sim3.breaches, 0, 'k=3 absorbs the third row on a fresh account');
    assert.equal(sim3.fullActivationTs, events[2].t, 'account 3 first demand = the third row');
  });

  test('rolling eviction: a row 5h+eps later re-fits account 1 (k=1 zero-breach)', function () {
    var events = ev([[0, 60], [5 * H + 1000, 60]]);
    var sim = pf.fefoSimulate(events, T, 1);
    assert.equal(sim.breaches, 0, 'the t0 entry is evicted (ts <= t-5h) before the headroom check');
    assert.equal(sim.fullActivationTs, events[0].t, 'single account, active from the first row');
  });

  test('weekly reset: the same account serves a new ISO week from zero', function () {
    var t0 = Date.UTC(2026, 11, 7, 8); // Mon 2026-12-07 -> W50
    var events = [
      { t: t0, v: 95 },
      { t: t0 + 1 * H, v: 50 }, // W50 still: 95+50 > weekly 150? headroom check -> next account
      { t: Date.UTC(2026, 11, 14, 8), v: 95 }, // Mon W51: same account resets
      { t: Date.UTC(2026, 11, 14, 8) + 1 * H, v: 50 },
    ];
    var sim = pf.fefoSimulate(events, TW, 1);
    assert.equal(sim.breaches, 2, 'k=1: each week holds 95 then breaches on the 50 (95+50>150)');
    var sim2 = pf.fefoSimulate(events, TW, 2);
    assert.equal(sim2.breaches, 0, 'k=2 absorbs the intra-week overflow; the reset reuses account 1 next week');
    assert.equal(sim2.fullActivationTs, events[1].t, 'account 2 activated in week 1, not again');
  });

  test('FEFO k can exceed the naive k (routing friction beats the global-peak bound)', function () {
    var events = ev([[0, 60], [1 * H, 60], [2 * H, 60]]);
    var stats = pf.demandStats(events);
    var naive = pf.naiveK(stats, T);
    assert.equal(naive.k, 2, 'sliding peak 180 / cap 100');
    var solved = pf.fefoSolve(events, T, naive.k);
    assert.equal(solved.k, 3, '60|60+60|60: at k=2 the third row fits neither account (60+60 each)');
    assert.equal(solved.infeasible, false);
    assert.equal(solved.breachesAtLowerK, 1, 'at k=2: exactly one breach');
    assert.equal(solved.firstBreachAtLowerTs, iso(events[2].t));
    assert.equal(solved.fullActivationTs, iso(events[2].t), 'the k-th account is created lazily — first demand = row 3');
  });

  test('a single row above the cap is infeasible at EVERY k (legs cannot be split)', function () {
    var solved = pf.fefoSolve(ev([[0, 150]]), T, 1);
    assert.equal(solved.k, null);
    assert.equal(solved.infeasible, true);
    assert.equal(solved.overCapRows, 1);
    assert.equal(solved.maxSingleRow, 150);
    assert.equal(solved.firstBreachTs, new Date(Date.UTC(2026, 11, 6, 8)).toISOString().slice(0, 16) + 'Z');
  });

  test('minimal-k search walks upward from the naive k (a valid lower bound)', function () {
    // naive k=2 (sliding 120 / cap 100); FEFO also 2 -> search finds it in one step
    var events = ev([[0, 60], [1 * H, 60]]);
    var naive = pf.naiveK(pf.demandStats(events), T);
    assert.equal(naive.k, 2);
    var solved = pf.fefoSolve(events, T, naive.k);
    assert.equal(solved.k, 2);
    assert.equal(solved.breachesAtLowerK, 1, 'the k-1 probe (k=1) breaches once — WHY two accounts');
    assert.equal(solved.firstBreachAtLowerTs, iso(events[1].t));
  });

  test('no published caps -> every demand fits (k=1, unverifiable inherits the naive verdict)', function () {
    var solved = pf.fefoSolve(ev([[0, 5000]]), { per5hCap: null, weeklyCap: null, monthlyCap: null }, 1);
    assert.equal(solved.k, 1);
    assert.equal(solved.infeasible, false);
  });
});

suite('factoryPlanFit — EST promo lever (rowDemand with promos)', function () {
  var H = 3600000;
  var CFGP = pf.parseVendorTiers(Object.assign({}, CFG_RAW, {
    offpeak_discount: { factor: 0.5, peak_days: 'Mon-Fri', peak_hours_utc: '06:00-10:00', estimated: true },
  }));
  CFGP.multipliers['glm-5.3-flash'].promo = { input: 1.15, cacheRead: 0.28, output: 4 };
  CFGP.multipliers['glm-5.3-flash'].promoFrom = '2026-11-24';
  CFGP.multipliers['glm-5.3-flash'].promoUntil = '2026-12-24';

  function flashRow(iso, cacheRead) {
    return { model: 'glm-5.3-flash', at: iso, prompt: 0, completion: 0, cacheRead: cacheRead };
  }

  test('off-peak rows count at half credits; peak hours count full', function () {
    var promoOffpeak = flashRow('2026-12-06T12:00:00Z', 10000); // Sunday 12:00 UTC: promo window + off-peak
    near(pf.rowDemand(promoOffpeak, 'z.ai', CFGP, 1, true), (10000 * 0.28 * 0.5) / 10000, 'promo coefficients AND off-peak x0.5 stack');
    var plainOffpeak = flashRow('2027-01-03T12:00:00Z', 10000); // Sunday, promo expired: off-peak only
    near(pf.rowDemand(plainOffpeak, 'z.ai', CFGP, 1, true), (10000 * 0.56 * 0.5) / 10000, 'off-peak x0.5 on standard coefficients');
    var peak = flashRow('2027-01-05T07:00:00Z', 10000);         // Tuesday 07:00 UTC = peak hours
    near(pf.rowDemand(peak, 'z.ai', CFGP, 1, true), (10000 * 0.56) / 10000, 'peak: no discount');
    near(pf.rowDemand(peak, 'z.ai', CFGP, 1, false), (10000 * 0.56) / 10000, 'promos OFF: identical');
    near(pf.rowDemand(peak, 'z.ai', CFGP, 1, false), (10000 * 0.56) / 10000, 'promos OFF ignores off-peak');
  });

  test('flash half-rate coefficients swap only inside the documented date window', function () {
    var inWindow = flashRow('2026-12-01T07:00:00Z', 10000);  // Mon 07:00 peak, inside promo
    var after = flashRow('2026-12-25T07:00:00Z', 10000);     // past promo_until: standard
    var before = flashRow('2026-11-23T07:00:00Z', 10000);    // before promo_from: standard
    near(pf.rowDemand(inWindow, 'z.ai', CFGP, 1, true), (10000 * 0.28) / 10000, '0.28 promo cacheRead');
    near(pf.rowDemand(after, 'z.ai', CFGP, 1, true), (10000 * 0.56) / 10000);
    near(pf.rowDemand(before, 'z.ai', CFGP, 1, true), (10000 * 0.56) / 10000);
  });

  test('promos never touch the requests-unit vendor (no invented kimi discounts)', function () {
    var row = { model: 'kimi-for-coding', at: '2026-12-06T12:00:00Z', requests: 40 };
    assert.equal(pf.rowDemand(row, 'moonshot', CFGP, 1, true), 40);
    assert.equal(pf.rowDemand(row, 'moonshot', CFGP, 1, false), 40);
  });

  test('planFit promos option re-computes naive + FEFO on the adjusted demand', function () {
    var CFGP2 = pf.parseVendorTiers(Object.assign({}, CFG_RAW, {
      offpeak_discount: { factor: 0.5, peak_days: 'Mon-Fri', peak_hours_utc: '06:00-10:00', estimated: true },
    })); // fresh parse — the earlier tests mutate CFGP with a promo swap
    var t0 = Date.UTC(2026, 11, 6, 8); // Sunday = off-peak
    var rows = [
      { model: 'glm-5.3-flash', at: new Date(t0).toISOString(), prompt: 0, completion: 0, cacheRead: 20000000, requests: 0 }, // 1120 cr full / 560 off-peak
      { model: 'glm-5.3-flash', at: new Date(t0 + H).toISOString(), prompt: 0, completion: 0, cacheRead: 20000000, requests: 0 },
      { model: 'kimi-for-coding', at: new Date(t0 + H).toISOString(), prompt: 0, completion: 0, cacheRead: 0, requests: 350 },
    ];
    var off = pf.planFit(rows, CFGP2, undefined, { promos: false });
    var on = pf.planFit(rows, CFGP2, undefined, { promos: true });
    near(off.pools[0].slidingPeak5h, 2240, '2x1120 standard credits');
    near(on.pools[0].slidingPeak5h, 1120, 'off-peak Sunday: half credits');
    assert.equal(off.pools[0].tiers[0].k, 2, 'Lite naive k at standard: max(ceil(2240/2000), ceil(2240/10000))');
    assert.equal(on.pools[0].tiers[0].k, 1, 'Lite naive k=1 with promos (1120 fits both caps)');
    assert.equal(on.pools[1].slidingPeak5h, 350, 'kimi untouched by the promo lever');
  });
});

suite('factoryPlanFit — planFit end-to-end (disjoint vendor pools, cheapest combo)', function () {
  // 5h window (t0..t0+5h) carrying: a 560 + 17,000 credit glm burst, a
  // 350-request Kimi burst, and one uncovered claude row.
  var t0 = Date.UTC(2026, 11, 6, 8);
  var rows = [
    { model: 'glm-5.3-flash', at: new Date(t0).toISOString(), prompt: 0, completion: 0, cacheRead: 100000000, requests: 3 },
    { model: 'glm-5.3', at: new Date(t0 + 3600000).toISOString(), prompt: 0, completion: 0, cacheRead: 100000000, requests: 3 },
    { model: 'kimi-for-coding', at: new Date(t0 + 3600000).toISOString(), prompt: 100, completion: 100, cacheRead: 0, requests: 350 },
    { model: 'kimi-for-coding', at: new Date(t0 + 2 * 3600000).toISOString(), prompt: 0, completion: 0, cacheRead: 0, requests: 10 },
    { model: 'claude-sonnet', at: new Date(t0 + 3600000).toISOString(), prompt: 999999, completion: 999, cacheRead: 0 },
  ];

  test('pools exist only for vendors with scoped demand; uncovered rows stay silent', function () {
    var fit = pf.planFit(rows, CFG);
    assert.deepEqual(fit.pools.map(function (p) { return p.vendor; }), ['z.ai', 'moonshot']);
    var z = fit.pools[0], m = fit.pools[1];
    assert.equal(z.rows, 2, 'glm rows only');
    assert.equal(m.rows, 2, 'kimi rows only');
    near(z.slidingPeak5h, (100000000 * 0.56 + 100000000 * 1.7) / 10000,
      'z.ai sliding peak = both glm rows inside one 5h window: 5600 + 17000 credits');
    assert.equal(m.slidingPeak5h, 360, 'kimi 5h peak = 350+10 requests (coeff 1)');
  });

  test('cheapest combo prefers FEFO-resolvable tiers; naive fallback only when no tier drains', function () {
    var fit = pf.planFit(rows, CFG);
    var z = fit.pools[0], m = fit.pools[1];
    // naive (lower bounds): Lite k=12 (ceil(22600/200), weekly clears), Pro k=2, Max k=1
    assert.equal(z.tiers[0].k, 12);
    assert.equal(z.tiers[0].binding, '5h sliding peak');
    assert.equal(z.tiers[1].k, 2);
    near(z.tiers[2].coverUsd, 168, 'Max k=1');
    // FEFO: the 17,000-credit glm-5.3 row exceeds Lite (200) and Pro (12000)
    // caps -> those tiers are infeasible (legs cannot be split); Max (28000)
    // drains both rows in ONE account (560+17000 <= 28000) -> FEFO k=1
    assert.equal(z.tiers[0].fefo.infeasible, true);
    assert.equal(z.tiers[1].fefo.infeasible, true);
    assert.equal(z.tiers[2].fefo.k, 1);
    // moonshot: the 350-request row exceeds the est 300 cap -> naive fallback
    assert.equal(m.tiers[0].fefo.infeasible, true);
    assert.equal(m.tiers[0].k, 2);
    // combo prefers the FEFO-resolvable Max ($168) over the cheaper naive
    // Pro bound ($160) — a bound the drain cannot actually meet
    assert.deepEqual(fit.cheapestCombo.parts.map(function (p) { return p.vendor + ':' + p.tier + ':k' + p.k + ':' + p.fitted; }),
      ['z.ai:GLM Coding Plan Max:k1:fefo', 'moonshot:Kimi Code Plus:k2:naive']);
    near(fit.cheapestCombo.totalUsd, 168 + 38);
    assert.ok(fit.cheapestCombo.anyEstimated, 'any Kimi part estimated -> combo flagged');
  });

  test('fully drainable demand: FEFO k equals naive k and combo is FEFO-cover', function () {
    var t0 = Date.UTC(2026, 11, 6, 8);
    var small = [
      { model: 'glm-5.3-flash', at: new Date(t0).toISOString(), prompt: 0, completion: 0, cacheRead: 3000000, requests: 0 }, // 168 cr
      { model: 'glm-5.3-flash', at: new Date(t0 + 3600000).toISOString(), prompt: 0, completion: 0, cacheRead: 1000000, requests: 0 }, // 56 cr
      { model: 'kimi-for-coding', at: new Date(t0 + 3600000).toISOString(), prompt: 0, completion: 0, cacheRead: 0, requests: 120 },
    ];
    var fit = pf.planFit(small, CFG);
    var z = fit.pools[0];
    near(z.slidingPeak5h, 224, '168 + 56 inside one 5h window: solo fits on every tier');
    assert.equal(z.tiers[2].fefo.k, 1, 'Max drains both rows in one account');
    assert.equal(z.tiers[2].fefo.fullActivationTs != null, true);
    // kimi 120 <= est 300: FEFO resolvable at k=1
    var m = fit.pools[1];
    assert.equal(m.tiers[0].fefo.k, 1);
    assert.deepEqual(fit.cheapestCombo.parts.map(function (p) { return p.tier + ':k' + p.k + ':' + p.fitted; }),
      ['GLM Coding Plan Lite:k1:fefo', 'Kimi Code Plus:k1:fefo'],
      'Lite $18 beats Pro $80 and Max $168; Kimi Plus $19');
    near(fit.cheapestCombo.totalUsd, 18 + 19);
  });

  test('request coefficient scales the Kimi pool, not the z.ai pool', function () {
    var fit = pf.planFit(rows, CFG, 2);
    assert.equal(fit.pools[1].slidingPeak5h, 720, 'requests * 2');
    assert.equal(fit.pools[0].slidingPeak5h, 22600, 'credits untouched');
  });

  test('repos without model coverage produce no pools -> caller renders nothing', function () {
    var fit = pf.planFit([
      { model: 'claude-sonnet', at: new Date(t0).toISOString(), prompt: 10, completion: 10 },
      { model: 'gpt-5', at: new Date(t0).toISOString(), prompt: 10, completion: 10 },
    ], CFG);
    assert.equal(fit.pools.length, 0);
    assert.equal(fit.cheapestCombo.parts.length, 0);
    assert.equal(fit.cheapestCombo.totalUsd, 0);
    var fitEmpty = pf.planFit([], CFG);
    assert.equal(fitEmpty.pools.length, 0);
  });

  test('scoped rows with no quota value (missing multiplier) still stay silent', function () {
    var fit = pf.planFit([
      { model: 'glm-9.9', at: new Date(t0).toISOString(), prompt: 10, completion: 10, requests: 0 },
    ], CFG);
    assert.equal(fit.pools.length, 0, 'a glm-9.9 row is vendor-scoped but credits-silent (no coefficients)');
  });
});

suite('factoryPlanFit — period filter + span (TCO normalisation inputs)', function () {
  var t0 = Date.UTC(2026, 11, 6, 10);

  test('filterRowsByCutoff: cutoff inclusive, unparsable at dropped in windowed mode, null = all', function () {
    var rows = [
      { at: new Date(t0).toISOString() },
      { at: new Date(t0 - 1).toISOString() },
      { at: 'not-a-date' },
      { noAt: true },
    ];
    assert.equal(pf.filterRowsByCutoff(rows, t0).length, 1, 'only rows at/after cutoff; bad at drops');
    assert.equal(pf.filterRowsByCutoff(rows, null).length, 4, 'all-time keeps everything');
    assert.deepEqual(pf.filterRowsByCutoff(null, null), []);
  });

  test('spanDays from the rows own stamps (min 1h floor), null when nothing is dated', function () {
    var rows = [{ at: new Date(t0).toISOString() }, { at: new Date(t0 + 5 * 86400000).toISOString() }];
    near(pf.spanDays(rows), 5);
    assert.equal(pf.spanDays([{ at: new Date(t0).toISOString() }]), 1 / 24, 'same-stamp rows floor at 1h');
    assert.equal(pf.spanDays([{ noAt: true }]), null);
    assert.equal(pf.spanDays([]), null);
  });
});

suite('factoryPlanFit — module surface (browser global + test double-load)', function () {
  test('the esbuild bundle attaches window.FACTORY_PLAN_FIT from this module', function () {
    var bundle = file_read({ path: 'js/proto-board.js' });
    assert.contains(bundle, 'FACTORY_PLAN_FIT', 'global attach must survive bundling');
    assert.contains(bundle, 'require_planFit', 'bundle must actually pull the module in');
  });

  test('the analytics modal wires the expander, the config fetch and the renderer', function () {
    var bundle = file_read({ path: 'js/proto-board.js' });
    assert.contains(bundle, 'data/vendor-subscriptions.json', 'tier config fetched from the committed file');
    assert.contains(bundle, 'an-sub-body');
    assert.contains(bundle, 'renderSubFit');
    assert.contains(bundle, 'EXPERIMENTAL', 'the view self-labels as experimental');
    assert.contains(bundle, 'vendorTiersCache', 'config cache follows the fetchPricing TTL pattern (null expires, usable config sticks)');
    assert.contains(bundle, 'is-cheaper', 'the cheaper-than-paygo highlight state exists');
    assert.contains(bundle, 'cheaper than pay-go', 'the quiet tag renders on the highlighted TCO line');
    // the expander markup itself lives in the two proto-board pages
    ['index.html', 'proto.html'].forEach(function (page) {
      var src = file_read({ path: page });
      assert.contains(src, 'anCostExp', page + ' carries the dashed expander');
      assert.contains(src, 'an-sub-body', page + ' carries the view body');
      assert.contains(src, 'Experimental', page + ' labels the expander experimental');
    });
  });
});
