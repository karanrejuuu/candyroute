import { describe, expect, it } from "vitest";
import { demandQuantile, fitRate, forecast, pooledRate, probDemandAtLeast, toIntervals, type StockEvent } from "@/lib/forecast";
import { DAY_MS, dayDiff } from "@/lib/time";

const now = new Date("2026-12-20T06:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
const count = (days: number, qty: number): StockEvent => ({ kind: "count", at: ago(days), qty });
const drop = (days: number, qty: number): StockEvent => ({ kind: "delivery", at: ago(days), qty });
const opts = { leadDays: 2, riskTolerance: 0.2, coverDays: 14, packSize: 5 };

describe("toIntervals", () => {
  it("adds deliveries between two counts", () => {
    expect(toIntervals([count(10, 5), drop(9, 30), count(0, 15)])).toMatchObject([{ sold: 20, days: 10, censored: false }]);
  });
  it("flags an empty shelf as censored", () => {
    expect(toIntervals([count(10, 20), count(0, 0)])[0]!.censored).toBe(true);
  });
  it("drops impossible counts and quick recounts", () => {
    expect(toIntervals([count(10, 5), count(5, 50)])).toEqual([]);
    expect(toIntervals([count(1, 5), count(0.9, 4)])).toEqual([]);
  });
  it("counts before restocking when both share a timestamp", () => {
    const [i] = toIntervals([count(10, 20), drop(5, 30), count(5, 10), count(0, 30)]);
    expect(i!.sold).toBe(10);
  });
});

describe("fitRate", () => {
  it("starts from the prior and moves to the shop's own rate", () => {
    expect(fitRate([], 3, now).perDay).toBeCloseTo(3);
    const steady = Array.from({ length: 8 }, (_, i) => ({ sold: 70, days: 10, censored: false, end: ago(i * 10) }));
    expect(fitRate(steady, 3, now).perDay).toBeGreaterThan(6);
  });
  it("does not mistake an empty shelf for slow sales", () => {
    const gaps = [0, 14, 28].map((d) => ({ sold: 30, days: 14, end: ago(d) }));
    const naive = fitRate(gaps.map((g) => ({ ...g, censored: false })), 5, now).perDay;
    const corrected = fitRate(gaps.map((g) => ({ ...g, censored: true })), 5, now).perDay;
    expect(corrected).toBeGreaterThan(naive);
  });
  it("weights recent behaviour more", () => {
    const fast = { sold: 60, days: 10, censored: false };
    const slow = { sold: 10, days: 10, censored: false };
    const speeding = fitRate([{ ...slow, end: ago(90) }, { ...fast, end: ago(0) }], 3, now).perDay;
    const slowing = fitRate([{ ...fast, end: ago(90) }, { ...slow, end: ago(0) }], 3, now).perDay;
    expect(speeding).toBeGreaterThan(slowing);
  });
});

describe("predictive distribution", () => {
  const rate = { a: 28, b: 14 };
  it("is a proper, monotone tail", () => {
    expect(probDemandAtLeast(0, rate, 5)).toBe(1);
    expect(probDemandAtLeast(10, rate, 0)).toBe(0);
    let prev = 1;
    for (let k = 1; k < 60; k++) {
      const p = probDemandAtLeast(k, rate, 7);
      expect(p).toBeLessThanOrEqual(prev);
      prev = p;
    }
    expect(prev).toBeLessThan(0.001);
  });
  it("has the right mean", () => {
    let mean = 0;
    for (let k = 1; k < 400; k++) mean += probDemandAtLeast(k, rate, 7);
    expect(mean).toBeCloseTo(14, 3);
  });
  it("quantile inverts the tail", () => {
    const q = demandQuantile(0.8, rate, 7);
    expect(1 - probDemandAtLeast(q + 1, rate, 7)).toBeGreaterThanOrEqual(0.8);
    expect(1 - probDemandAtLeast(q, rate, 7)).toBeLessThan(0.8);
  });
});

describe("forecast", () => {
  const steady = [count(30, 60), count(20, 40), count(10, 20), drop(10, 40), count(0, 40)];
  const rate = fitRate(toIntervals(steady), 2, now);
  it("says when to call, before the shelf empties", () => {
    const f = forecast(steady, rate, now, opts);
    expect(f.stockNow).toBe(40);
    expect(f.perDay).toBeCloseTo(2, 0);
    expect(dayDiff("2026-12-20", f.runsOutOn!)).toBeGreaterThanOrEqual(18);
    expect(dayDiff(f.callBy!, f.runsOutOn!)).toBeGreaterThanOrEqual(2);
  });
  it("treats a reported empty shelf as urgent", () => {
    const f = forecast([...steady.slice(0, -1), count(0, 0)], rate, now, opts);
    expect(f).toMatchObject({ emptyNow: 1, runsOutOn: "2026-12-20", callBy: "2026-12-20" });
  });
  it("suggests whole packs", () => {
    const f = forecast([count(0, 0)], rate, now, opts);
    expect(f.suggestedQty % 5).toBe(0);
    expect(f.suggestedQty).toBeGreaterThanOrEqual(28);
  });
  it("asks for a call when nothing is known", () => {
    expect(forecast([], fitRate([], 2, now), now, opts)).toMatchObject({ callBy: "2026-12-20", runsOutOn: null, confidence: "low" });
  });
  it("ignores events dated in the future", () => {
    expect(forecast([count(0, 10), drop(-3, 50)], rate, now, opts).stockNow).toBe(10);
  });
});

it("pooledRate keeps shops that ran empty", () => {
  const end = ago(0);
  const slow = [{ sold: 20, days: 20, censored: false, end }];
  const fast = [{ sold: 160, days: 20, censored: true, end }];
  expect(pooledRate([slow, fast], 2, now)).toBeGreaterThan(pooledRate([slow], 2, now));
});

it("recovers a fast shop's rate even when it always sells out", () => {
  // Shelf of 30 lasting an unknown part of each 7-day gap, plus one clean reading at 8/day.
  const gaps = [0, 7, 14, 21].map((d) => ({ sold: 30, days: 7, censored: true, end: ago(d) }));
  const clean = { sold: 16, days: 2, censored: false, end: ago(3) };
  const r = fitRate([...gaps, clean], 3, now).perDay;
  expect(r).toBeGreaterThan(30 / 7);
});
