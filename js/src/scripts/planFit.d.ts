// Type surface of planFit.js (plain-JS module, dual-loaded: browser global
// window.FACTORY_PLAN_FIT via the esbuild bundle + module.exports for the
// unit-test loadModule). Math ported from audit/fa-reporting-data/plan_fit.py.

export type PlanFitMult = { input: number; cacheRead: number; output: number };

export type PlanFitTier = {
  vendor: string;
  plan: string;
  name: string;
  monthlyPrice: number;
  units: string;
  per5hCap: number | null;
  weeklyCap: number | null;
  monthlyCap: number | null;
  modelScope: string[];
  sourceUrl: string;
  asOf: string;
  estimated: boolean;
  estimatedFields: Record<string, string>;
  capsEstimated: boolean;
};

export type PlanFitConfig = {
  experimental: boolean;
  asOf: string;
  notes: string[];
  requestsCoefficient: number;
  multipliers: Record<string, PlanFitMult>;
  tiers: PlanFitTier[];
};

export type PlanFitDemandEvent = { t: number; v: number };

export type PlanFitStats = {
  total: number;
  slidingPeak5h: number;
  slidingPeakStartTs: number | null;
  fixedWindows: Record<string, number>;
  weeks: Record<string, number>;
  peakWeek: number;
  peakWeekName: string | null;
};

export type PlanFitTierVerdict = PlanFitTier & {
  k: number;
  binding: string;
  soloFits: boolean;
  coverUsd: number;
  breachedWindows: number;
  breachedWeeks: number;
};

export type PlanFitPool = {
  vendor: string;
  unit: string;
  rows: number;
  total: number;
  slidingPeak5h: number;
  slidingPeakStartTs: number | null;
  fixedWindows: Record<string, number>;
  peakWeek: number;
  peakWeekName: string | null;
  tiers: PlanFitTierVerdict[];
};

export type PlanFitComboPart = {
  vendor: string;
  tier: string;
  k: number;
  price: number;
  costUsd: number;
  estimated: boolean;
};

export type PlanFitResult = {
  pools: PlanFitPool[];
  cheapestCombo: { parts: PlanFitComboPart[]; totalUsd: number; anyEstimated: boolean };
};

declare const planFit: {
  WIN5_MS: number;
  parseVendorTiers(parsed: unknown): PlanFitConfig | null;
  vendorOf(model: unknown, tiers: PlanFitTier[]): string | null;
  rowCredits(row: unknown, mult: PlanFitMult | null): number;
  rowRequests(row: unknown, coeff: number): number;
  filterRowsByCutoff(rows: unknown[], cutoffMs: number | null): unknown[];
  spanDays(rows: { at?: string | null }[]): number | null;
  demandEvents(rows: unknown[], valueFn: (row: unknown) => number): PlanFitDemandEvent[];
  isoWeekName(ms: number): string;
  slidingPeak(events: PlanFitDemandEvent[]): { peak: number; startTs: number | null };
  demandStats(events: PlanFitDemandEvent[]): PlanFitStats;
  naiveK(stats: PlanFitStats, tier: PlanFitTier): { k: number; binding: string };
  soloBreaches(stats: PlanFitStats, tier: PlanFitTier): { windows: number; weeks: number; byWeek: Record<string, number> };
  solveTier(stats: PlanFitStats, tier: PlanFitTier): PlanFitTierVerdict;
  planFit(rows: unknown[], cfg: PlanFitConfig, reqCoeff?: number): PlanFitResult;
};

export default planFit;
