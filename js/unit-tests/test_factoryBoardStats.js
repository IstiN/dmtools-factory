/**
 * Unit tests for the ANALYTICS pricing math — js/src/scripts/boardStats.ts
 * shipped as the DOM-free CJS bundle js/boardStats.js (esbuild, same build
 * step as js/proto-board.js; loadModule evals CommonJS, hence --format=cjs).
 *
 * Behavioral, not string-pins: these pin the ENGINE PARITY of the
 * pay-as-you-go $ (dmtools-agents js/factoryState.js rowCost + pricing
 * reader) — absent/malformed table → tokens-only, invalid entries skipped,
 * default:null → unknown models unpriced, all-zero rates → genuine $0.00,
 * 1e-6 rounding, window edges — review round on PR #7 (Fix 1).
 */

var assert = globalThis.assert;

var stats = loadModule('js/boardStats.js');

var MIN = 60 * 1000;
var DAY = 24 * 60 * 60 * 1000;

// claude-style list rates (USD/Mtok) used across the math tests
var RATES = { input: 3, output: 15, cacheRead: 0.3 };

function iso(ms) { return new Date(ms).toISOString(); }

suite('factoryBoardStats — parsePricingEntry (engine parsePricingEntry parity)', function () {
  test('valid entry passes through; numeric strings coerce (hand-edited files)', function () {
    assert.deepEqual(stats.parsePricingEntry({ input: 3, output: 15, cacheRead: 0.3 }),
      { input: 3, output: 15, cacheRead: 0.3 });
    assert.deepEqual(stats.parsePricingEntry({ input: '3', output: '15' }),
      { input: 3, output: 15, cacheRead: 0 });
  });

  test('cacheRead optional → 0; a bad cacheRead falls back to 0, never poisons the entry', function () {
    assert.equal(stats.parsePricingEntry({ input: 1, output: 2 }).cacheRead, 0);
    assert.equal(stats.parsePricingEntry({ input: 1, output: 2, cacheRead: 'nope' }).cacheRead, 0);
    assert.equal(stats.parsePricingEntry({ input: 1, output: 2, cacheRead: -4 }).cacheRead, 0);
    assert.deepEqual(stats.parsePricingEntry({ input: 1, output: 2, cacheRead: '0.25' }),
      { input: 1, output: 2, cacheRead: 0.25 });
  });

  test('missing/negative input or output → null (entry can price nothing)', function () {
    assert.equal(stats.parsePricingEntry({ input: -1, output: 2 }), null);
    assert.equal(stats.parsePricingEntry({ input: 1, output: -2 }), null);
    assert.equal(stats.parsePricingEntry({ input: 1 }), null);
    assert.equal(stats.parsePricingEntry({ output: 2 }), null);
    assert.equal(stats.parsePricingEntry({ input: 'x', output: 2 }), null);
  });

  test('non-object payloads → null (arrays, strings, null, numbers)', function () {
    assert.equal(stats.parsePricingEntry(null), null);
    assert.equal(stats.parsePricingEntry('rate'), null);
    assert.equal(stats.parsePricingEntry([1, 2]), null);
    assert.equal(stats.parsePricingEntry(5), null);
  });
});

suite('factoryBoardStats — parseModelPricing (the pricing-table loader)', function () {
  test('top-level garbage → null; empty table → null (never a Σ$ that cannot move)', function () {
    assert.equal(stats.parseModelPricing(null), null);
    assert.equal(stats.parseModelPricing(undefined), null);          // fetch 404 → catch → null feeds here
    assert.equal(stats.parseModelPricing('not json'), null);         // malformed body
    assert.equal(stats.parseModelPricing([]), null);
    assert.equal(stats.parseModelPricing(42), null);
    assert.equal(stats.parseModelPricing({}), null);                 // {} → tokens-only
  });

  test('invalid entries are SKIPPED, valid entries stay alive (one typo never blanks the table)', function () {
    var t = stats.parseModelPricing({
      good: { input: 1, output: 2, cacheRead: 0.1 },
      neg: { input: -5, output: 2 },
      string: 'oops',
      emptyish: {}
    });
    assert.notEqual(t, null);
    assert.equal(t.rates.good.input, 1);
    assert.equal('neg' in t.rates, false);
    assert.equal('string' in t.rates, false);
    assert.equal('emptyish' in t.rates, false);
    assert.equal(t.defaultRates, null);
  });

  test('a payload with NO usable rate anywhere → null', function () {
    assert.equal(stats.parseModelPricing({ a: { input: -1, output: -1 } }), null);
    assert.equal(stats.parseModelPricing({ a: 'x', b: {} }), null);
  });

  test('"default" prices unknown models; "default": null → unknowns stay unpriced', function () {
    var withDefault = stats.parseModelPricing({
      known: { input: 1, output: 1 },
      default: { input: 7, output: 8, cacheRead: 0 }
    });
    assert.deepEqual(withDefault.defaultRates, { input: 7, output: 8, cacheRead: 0 });
    assert.equal('default' in withDefault.rates, false);            // never a model id

    var nullDefault = stats.parseModelPricing({
      known: { input: 1, output: 1 },
      default: null
    });
    assert.notEqual(nullDefault, null);
    assert.equal(nullDefault.defaultRates, null);
  });
});

suite('factoryBoardStats — ratesFor', function () {
  var T = stats.parseModelPricing({
    kimi: { input: 0, output: 0, cacheRead: 0 },
    default: { input: 2, output: 2, cacheRead: 0 }
  });

  test('explicit hit → default → null; absent model / empty id / null table → null', function () {
    assert.deepEqual(stats.ratesFor(T, 'kimi'), { input: 0, output: 0, cacheRead: 0 });
    assert.deepEqual(stats.ratesFor(T, 'zzz-unknown'), { input: 2, output: 2, cacheRead: 0 });
    assert.equal(stats.ratesFor(T, ''), null);
    assert.equal(stats.ratesFor(T, null), null);
    assert.equal(stats.ratesFor(null, 'kimi'), null);
  });

  test('unknown model with "default": null → unpriced (tokens-only row)', function () {
    var t = stats.parseModelPricing({ known: { input: 1, output: 1 }, default: null });
    assert.equal(stats.ratesFor(t, 'mystery-model'), null);
  });
});

suite('factoryBoardStats — rowCostUsd (engine rowCost parity)', function () {
  test('cost = input/1e6*prompt + output/1e6*completion + cacheRead/1e6*cacheRead', function () {
    // 3*1 + 15*0.1 + 0.3*0.05 = 3 + 1.5 + 0.015
    assert.equal(stats.rowCostUsd(
      { prompt: 1000000, completion: 100000, cacheRead: 50000 }, RATES), 4.515);
    // zero-token row → genuine 0 when rates exist
    assert.equal(stats.rowCostUsd({ prompt: 0, completion: 0 }, RATES), 0);
  });

  test('missing rates → null (never a fake 0); null row → null', function () {
    assert.equal(stats.rowCostUsd({ prompt: 100 }, null), null);
    assert.equal(stats.rowCostUsd(null, RATES), null);
  });

  test('1e-6 rounding — float noise never reaches the board', function () {
    // 0.1/1e6 + 0.2/1e6 + 0.3/1e6 = 6e-7 of float dust → rounds to the
    // 1e-6 grid exactly like the engine's Math.round(cost * 1e6) / 1e6
    var r = { input: 0.1, output: 0.2, cacheRead: 0.3 };
    assert.equal(stats.rowCostUsd({ prompt: 1, completion: 1, cacheRead: 1 }, r), 0.000001);
    var c = stats.rowCostUsd({ prompt: 333333, completion: 111111, cacheRead: 77777 }, r);
    assert.equal(c, Math.round(c * 1e6) / 1e6);
  });

  test('cacheRead fallback mirrors the engine exactly: +cacheRead || +cache_read || 0', function () {
    // 3/1e6*1M prompt = $3; cache 1M at 0.3/1e6 = $0.30 more
    // snake_case producer-drift key prices when camelCase absent
    assert.equal(stats.rowCostUsd(
      { prompt: 1000000, completion: 0, cache_read: 1000000 }, RATES), 3.3);
    // numeric string coerces ("hand-edited" reports)
    assert.equal(stats.rowCostUsd(
      { prompt: 1000000, completion: 0, cacheRead: '1000000' }, RATES), 3.3);
    // both absent → 0 (cacheRead priced at 0)
    assert.equal(stats.rowCostUsd({ prompt: 1000000, completion: 0 }, RATES), 3);
  });
});

suite('factoryBoardStats — computeRepoOverview $ (window, partial tables, $0.00)', function () {
  var NOW = Date.parse('2026-12-10T12:00:00Z');

  function rowsByWindow() {
    return {
      'pr-1': [{ leg: 'dev', at: iso(NOW - 1 * DAY), model: 'claude-x', prompt: 1000000, completion: 0, cacheRead: 0 }],
      'pr-2': [{ leg: 'review', at: iso(NOW - 14 * DAY), model: 'claude-x', prompt: 1000000, completion: 0, cacheRead: 0 }],
      'pr-3': [{ leg: 'rework', at: iso(NOW - 15 * DAY), model: 'claude-x', prompt: 1000000, completion: 0, cacheRead: 0 }]
    };
  }

  test('no pricing (404 / malformed / {} → null table) → tokens-only: costUsd null, pricedLegs 0', function () {
    var ov = stats.computeRepoOverview(rowsByWindow(), null, [], NOW, 30, null);
    assert.equal(ov.costUsd, null);
    assert.equal(ov.pricedLegs, 0);
    assert.ok(ov.totalTokens > 0);
  });

  test('Σ$ respects the period window; the cutoff row itself is IN (t >= cutoff, engine parity)', function () {
    var pricing = stats.parseModelPricing({ 'claude-x': { input: 3, output: 15, cacheRead: 0.3 } });
    var ov14 = stats.computeRepoOverview(rowsByWindow(), null, [], NOW, 14, pricing);
    // pr-1 (now-1d, $3) + pr-2 (exactly at the 14d cutoff, $3 — inclusive edge);
    // pr-3 (now-15d) stays out of the window entirely
    assert.equal(ov14.pricedLegs, 2);
    assert.equal(ov14.costUsd, 6);
    var ovAll = stats.computeRepoOverview(rowsByWindow(), null, [], NOW, null, pricing);
    assert.equal(ovAll.pricedLegs, 3);
    assert.equal(ovAll.costUsd, 9);
  });

  test('all-zero-rate model (kimi-style) → genuine $0.00 cost, NOT null; pricedLegs counts it', function () {
    var kimiTable = stats.parseModelPricing({ kimi: { input: 0, output: 0, cacheRead: 0 } });
    var ov = stats.computeRepoOverview(
      { 'pr-9': [{ leg: 'dev', at: iso(NOW - 2 * DAY), model: 'kimi', prompt: 500000, completion: 9000, cacheRead: 60000 }] },
      null, [], NOW, 14, kimiTable);
    assert.equal(ov.pricedLegs, 1);
    assert.equal(ov.costUsd, 0);
    assert.notEqual(ov.costUsd, null);
  });

  test('unknown model with "default": null → row unpriced, tokens still counted; pricedLegs < legs', function () {
    var pricing = stats.parseModelPricing({
      'glm-5.3-flash': { input: 0.15, output: 0.5, cacheRead: 0.03 },
      default: null
    });
    var ov = stats.computeRepoOverview(
      { 'pr-500': [{ leg: 'dev', at: iso(NOW - 5 * DAY), model: 'glm-5.3-flash', prompt: 200000, completion: 50000, cacheRead: 150000 },
                   { leg: 'dev', at: iso(NOW - 3 * DAY), model: 'mystery-model', prompt: 70000, completion: 9000, cacheRead: 10000 }] },
      null, [], NOW, 14, pricing);
    assert.equal(ov.pricedLegs, 1);
    assert.ok(ov.pricedLegs < ov.tokens.legs);
    // 0.15*0.2 + 0.5*0.05 + 0.03*0.15
    assert.equal(ov.costUsd, 0.0595);
    assert.equal(ov.totalTokens, 489000);
  });

  test('grand-Σ parity: priced + unpriced overviews → only cost-bearing repos sum; all-unpriced → null', function () {
    var pricing = stats.parseModelPricing({ kimi: { input: 0, output: 0, cacheRead: 0 } });
    var priced = stats.computeRepoOverview(
      { 'pr-1': [{ leg: 'dev', at: iso(NOW - 1 * DAY), model: 'kimi', prompt: 1, completion: 1 }] },
      null, [], NOW, 14, pricing);
    var unpriced = stats.computeRepoOverview(
      { 'pr-2': [{ leg: 'dev', at: iso(NOW - 1 * DAY), model: 'zzz', prompt: 999999, completion: 999999 }] },
      null, [], NOW, 14, pricing);
    // the modal's grand total: bundles.filter(b => b.overview.costUsd != null).reduce(...)
    var bundles = [{ overview: priced }, { overview: unpriced }];
    var costBundles = bundles.filter(function (b) { return b.overview.costUsd != null; });
    assert.equal(costBundles.length, 1);
    var grand = costBundles.length ? costBundles.reduce(function (s, b) { return s + b.overview.costUsd; }, 0) : null;
    assert.equal(grand, 0);
    var none = [{ overview: unpriced }, { overview: unpriced }].filter(function (b) { return b.overview.costUsd != null; });
    assert.equal(none.length ? none.reduce(function (s, b) { return s + b.overview.costUsd; }, 0) : null, null);
  });
});
