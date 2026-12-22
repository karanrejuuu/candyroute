import { DAY_MS, addDays, dayOf } from "./time";

/**
 * Shelf-stock forecasting from sparse, irregular observations.
 *
 * Nobody scans candy at a small shop's till, so sales are never seen directly. What we do see is
 * a stock count now and then (on a call or a visit) and every delivery. Between two counts:
 *
 *     sold = first count + delivered in between - second count
 *
 * Each shop/product has a Poisson sales rate with a Gamma prior centred on the rate across all
 * shops. A new shop therefore starts at the average and moves to its own rate as counts arrive.
 * The predictive distribution of future demand is negative binomial, which gives a *probability*
 * of running out, not just a point estimate.
 */

export type StockEvent =
  | { kind: "count"; at: string; qty: number }
  | { kind: "delivery"; at: string; qty: number };

export interface Interval {
  sold: number;
  days: number;
  /** The shelf was empty at the end, so demand may have been higher than what was sold. */
  censored: boolean;
  end: string;
}

export interface Rate {
  /** Gamma shape and rate (per day). */
  a: number;
  b: number;
  perDay: number;
  intervals: number;
}

export interface Forecast {
  perDay: number;
  /** Expected packs on the shelf right now. */
  stockNow: number;
  /** Probability the shelf is already empty. */
  emptyNow: number;
  /** First day on which being empty is more likely than not. Null when beyond the horizon. */
  runsOutOn: string | null;
  /** Latest day to call and still deliver before the risk passes the tolerance. */
  callBy: string | null;
  suggestedQty: number;
  confidence: "low" | "medium" | "high";
  lastCountAt: string | null;
}

export interface ForecastOptions {
  leadDays: number;
  /** Accept at most this chance of the shelf being empty when the delivery lands. */
  riskTolerance: number;
  /** How many days a delivery should last. */
  coverDays: number;
  packSize: number;
}

const PRIOR_DAYS = 14;
const HALF_LIFE_DAYS = 45;
const HORIZON_DAYS = 90;
/** Ignore gaps under six hours: they are recounts, not selling time. */
const MIN_INTERVAL_DAYS = 0.25;

const byTime = (x: StockEvent, y: StockEvent) =>
  Date.parse(x.at) - Date.parse(y.at) || (x.kind === y.kind ? 0 : x.kind === "count" ? -1 : 1);

export function toIntervals(events: StockEvent[]): Interval[] {
  const out: Interval[] = [];
  let last: { at: string; qty: number } | null = null;
  let delivered = 0;
  for (const e of [...events].sort(byTime)) {
    if (e.kind === "delivery") {
      delivered += e.qty;
      continue;
    }
    if (last) {
      const days = (Date.parse(e.at) - Date.parse(last.at)) / DAY_MS;
      const sold = last.qty + delivered - e.qty;
      // A negative figure means one of the counts was wrong. Dropping it beats learning from it.
      if (days >= MIN_INTERVAL_DAYS && sold >= 0) {
        out.push({ sold, days, censored: e.qty === 0, end: e.at });
      }
    }
    last = { at: e.at, qty: e.qty };
    delivered = 0;
  }
  return out;
}

export function fitRate(intervals: Interval[], priorPerDay: number, now: Date): Rate {
  const b0 = PRIOR_DAYS;
  const a0 = Math.max(priorPerDay, 0.01) * b0;
  const weighted = intervals.map((i) => ({
    ...i,
    w: 0.5 ** (Math.max(0, now.getTime() - Date.parse(i.end)) / DAY_MS / HALF_LIFE_DAYS),
  }));

  const solve = (exposure: (i: Interval) => number) => {
    let a = a0;
    let b = b0;
    for (const i of weighted) {
      a += i.w * i.sold;
      b += i.w * exposure(i);
    }
    return { a, b, perDay: a / b };
  };

  // When the shelf ended empty, selling stopped at some unknown moment before the count. Estimate
  // that moment from the current rate, refit, and repeat. Treating the whole gap as selling time
  // would make fast-moving shops look slow, which is exactly the wrong mistake to make.
  let fit = solve((i) => i.days);
  for (let k = 0; k < 12; k++) {
    const rate = fit.perDay;
    fit = solve((i) => (i.censored ? Math.min(i.days, Math.max(i.sold / rate, MIN_INTERVAL_DAYS)) : i.days));
  }
  return { ...fit, intervals: intervals.length };
}

/** Average rate across shops for one product, used as the prior. */
export function pooledRate(all: Interval[][], fallbackPerDay: number): number {
  let sold = 0;
  let days = 0;
  for (const shop of all) {
    for (const i of shop) {
      if (i.censored) continue;
      sold += i.sold;
      days += i.days;
    }
  }
  // Two weeks of pseudo-data keeps one odd shop from setting the average.
  return (sold + fallbackPerDay * PRIOR_DAYS) / (days + PRIOR_DAYS);
}

/** P(demand over `days` >= k) under the Gamma-Poisson (negative binomial) predictive. */
export function probDemandAtLeast(k: number, rate: Pick<Rate, "a" | "b">, days: number): number {
  if (k <= 0) return 1;
  if (days <= 0) return 0;
  const p = rate.b / (rate.b + days);
  const q = 1 - p;
  let logPmf = rate.a * Math.log(p);
  let cdf = Math.exp(logPmf);
  for (let n = 1; n < k; n++) {
    logPmf += Math.log(q) + Math.log((rate.a + n - 1) / n);
    cdf += Math.exp(logPmf);
  }
  return Math.min(1, Math.max(0, 1 - cdf));
}

/** Smallest quantity that covers demand over `days` with probability `level`. */
export function demandQuantile(level: number, rate: Pick<Rate, "a" | "b">, days: number): number {
  const p = rate.b / (rate.b + days);
  const q = 1 - p;
  let logPmf = rate.a * Math.log(p);
  let cdf = Math.exp(logPmf);
  let n = 0;
  while (cdf < level && n < 100_000) {
    n++;
    logPmf += Math.log(q) + Math.log((rate.a + n - 1) / n);
    cdf += Math.exp(logPmf);
  }
  return n;
}

export function forecast(events: StockEvent[], rate: Rate, now: Date, opts: ForecastOptions): Forecast {
  const past = events.filter((e) => Date.parse(e.at) <= now.getTime()).sort(byTime);
  const counts = past.filter((e) => e.kind === "count");
  const lastCount = counts.at(-1) ?? null;

  // Walk forward from the last known level, never letting the expected shelf go below zero.
  let level = 0;
  let since: number | null = null;
  for (const e of past) {
    const t = Date.parse(e.at);
    if (e.kind === "count") {
      level = e.qty;
    } else {
      const elapsed = since === null ? 0 : (t - since) / DAY_MS;
      level = Math.max(0, level - rate.perDay * elapsed) + e.qty;
    }
    since = t;
  }

  const elapsed = since === null ? 0 : (now.getTime() - since) / DAY_MS;
  const shelf = Math.round(level);
  const emptyBy = (daysAhead: number) => probDemandAtLeast(shelf, rate, elapsed + daysAhead);

  const today = dayOf(now);
  const known = since !== null;
  let runsOutOn: string | null = null;
  let callBy: string | null = null;
  if (known) {
    for (let d = 0; d <= HORIZON_DAYS && (runsOutOn === null || callBy === null); d++) {
      if (runsOutOn === null && emptyBy(d) >= 0.5) runsOutOn = addDays(today, d);
      if (callBy === null && emptyBy(d + opts.leadDays) >= opts.riskTolerance) callBy = addDays(today, d);
    }
  } else {
    callBy = today; // Never counted, never delivered: the only way to learn is to ask.
  }

  const stockNow = known ? Math.max(0, level - rate.perDay * elapsed) : 0;
  const atArrival = Math.max(0, stockNow - rate.perDay * opts.leadDays);
  const wanted = Math.max(0, demandQuantile(0.8, rate, opts.coverDays) - atArrival);
  const pack = Math.max(1, opts.packSize);

  const recent = lastCount !== null && now.getTime() - Date.parse(lastCount.at) < 21 * DAY_MS;
  return {
    perDay: rate.perDay,
    stockNow,
    emptyNow: known ? emptyBy(0) : 0,
    runsOutOn,
    callBy,
    suggestedQty: Math.ceil(wanted / pack) * pack,
    confidence: rate.intervals >= 4 && recent ? "high" : rate.intervals >= 2 ? "medium" : "low",
    lastCountAt: lastCount?.at ?? null,
  };
}
