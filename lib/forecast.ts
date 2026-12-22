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
  /** While on the phone: true if skipping an order now means ringing again within days. */
  orderNow: boolean;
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

const PRIOR_DAYS = 7;
/** Do not plan to ring the same shop twice inside this many days. */
export const MIN_CALL_GAP_DAYS = 5;
const HALF_LIFE_DAYS = 45;
const HORIZON_DAYS = 90;
/**
 * A shop's true rate wanders (weekends, festivals, school holidays). This is the assumed spread of
 * next fortnight's rate around the fitted one. With 0 the model is badly overconfident for fast
 * sellers: see evals/policy.ts, which measures it.
 */
const RATE_DRIFT_CV = 0.35;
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

  const solve = (demand: (i: Interval) => number) => {
    let a = a0;
    let b = b0;
    for (const i of weighted) {
      a += i.w * demand(i);
      b += i.w * i.days;
    }
    return { a, b, perDay: a / b };
  };

  // When the shelf ended empty we only know demand was *at least* what sold. Expectation
  // maximisation: replace the unknown demand with its expected value under the current rate, refit,
  // repeat. Without this, an under-supplied shop looks slow, gets small orders, and stays empty.
  let fit = solve((i) => i.sold);
  if (intervals.some((i) => i.censored)) {
    for (let k = 0; k < 60; k++) {
      const rate = fit.perDay;
      fit = solve((i) => (i.censored ? expectedDemandAbove(i.sold, rate * i.days) : i.sold));
      if (Math.abs(fit.perDay - rate) < 1e-4 * rate) break;
    }
  }
  // Widen the posterior by the drift, keeping its mean.
  const a = 1 / (1 / fit.a + RATE_DRIFT_CV ** 2);
  return { a, b: a / fit.perDay, perDay: fit.perDay, intervals: intervals.length };
}

/** E[D | D >= k] for Poisson demand D with the given mean. */
export function expectedDemandAbove(k: number, mean: number): number {
  let term = 1; // P(D = n) relative to P(D = k), which avoids underflow.
  let weight = 1;
  let sum = k;
  for (let n = k + 1; n < k + 10_000; n++) {
    term *= mean / n;
    weight += term;
    sum += n * term;
    if (n > mean && term < 1e-10 * weight) break;
  }
  return sum / weight;
}

/**
 * Typical rate across shops for one product, used as the prior. Averages fitted rates, so shops
 * that ran empty still count. Leaving them out would drop exactly the fastest sellers.
 */
export function pooledRate(all: Interval[][], fallbackPerDay: number, now: Date): number {
  const rates = all.filter((x) => x.length > 0).map((x) => fitRate(x, fallbackPerDay, now).perDay);
  // The fallback counts as two shops, so one odd shop cannot set the average.
  return (rates.reduce((t, r) => t + r, 0) + 2 * fallbackPerDay) / (rates.length + 2);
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
    orderNow: callBy !== null && callBy <= addDays(today, MIN_CALL_GAP_DAYS),
    suggestedQty: Math.ceil(wanted / pack) * pack,
    confidence: rate.intervals >= 4 && recent ? "high" : rate.intervals >= 2 ? "medium" : "low",
    lastCountAt: lastCount?.at ?? null,
  };
}

export interface ShelfPoint { t: number; level: number }
export interface ShelfSeries {
  /** Measured path: exact at each count, evenly sold in between. */
  past: ShelfPoint[];
  /** Expected path since the last count. */
  future: ShelfPoint[];
  counts: ShelfPoint[];
}

/** Data for the shelf chart. */
export function shelfSeries(events: StockEvent[], perDay: number, now: Date, daysBack: number, daysAhead: number): ShelfSeries {
  const from = now.getTime() - daysBack * DAY_MS;
  const to = now.getTime() + daysAhead * DAY_MS;
  const sorted = events.filter((e) => Date.parse(e.at) <= now.getTime()).sort(byTime);
  const lastCount = sorted.findLastIndex((e) => e.kind === "count");
  const past: ShelfPoint[] = [];
  const future: ShelfPoint[] = [];
  const counts: ShelfPoint[] = [];
  let level = 0;
  let t = 0;
  sorted.forEach((e, i) => {
    const at = Date.parse(e.at);
    const into = i <= lastCount ? past : future;
    if (e.kind === "count") {
      level = e.qty;
      counts.push({ t: at, level });
    } else {
      // Sell down to the moment of delivery at the pace seen up to the next count.
      const next = sorted.findIndex((x, j) => j > i && x.kind === "count");
      let pace = perDay;
      if (next !== -1 && t) {
        const more = sorted.slice(i, next).reduce((sum, x) => sum + x.qty, 0);
        const days = (Date.parse(sorted[next]!.at) - t) / DAY_MS;
        if (days > 0) pace = Math.max(0, (level + more - sorted[next]!.qty) / days);
      }
      if (t) level = Math.max(0, level - (pace * (at - t)) / DAY_MS);
      into.push({ t: at, level });
      level += e.qty;
    }
    into.push({ t: at, level });
    t = at;
  });
  if (t) {
    const start = future.at(-1) ?? { t, level };
    if (!future.length) future.push(start);
    const emptyAt = start.t + (start.level / perDay) * DAY_MS;
    if (emptyAt < to) future.push({ t: emptyAt, level: 0 }, { t: to, level: 0 });
    else future.push({ t: to, level: start.level - (perDay * (to - start.t)) / DAY_MS });
  }
  const clip = (points: ShelfPoint[]): ShelfPoint[] => {
    const inside = points.filter((p) => p.t >= from);
    const before = points.filter((p) => p.t < from).at(-1);
    const first = inside[0];
    if (!before || !first) return inside;
    const share = (from - before.t) / (first.t - before.t);
    return [{ t: from, level: before.level + (first.level - before.level) * share }, ...inside];
  };
  return { past: clip(past), future: clip(future), counts: counts.filter((c) => c.t >= from) };
}
