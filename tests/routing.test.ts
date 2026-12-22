import { describe, expect, it } from "vitest";
import { haversineKm, heldKarp, localSearch, planRoute, routeKm, type Stop } from "@/lib/routing";
import { mulberry32 } from "@/lib/random";

const depot = { lat: 18.52, lng: 73.85 };
function scatter(n: number, seed: number): Stop[] {
  const r = mulberry32(seed);
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, lat: 18.45 + r() * 0.14, lng: 73.78 + r() * 0.14 }));
}

describe("planRoute", () => {
  it("handles no stops and one stop", () => {
    expect(planRoute(depot, [])).toMatchObject({ order: [], km: 0 });
    expect(planRoute(depot, scatter(1, 1)).order).toEqual([1]);
  });
  it("matches brute force on small days", () => {
    for (let seed = 1; seed <= 15; seed++) {
      const stops = scatter(6, seed);
      let best = Infinity;
      const permute = (done: Stop[], left: Stop[]) => {
        if (!left.length) best = Math.min(best, routeKm(depot, done));
        left.forEach((s, i) => permute([...done, s], left.toSpliced(i, 1)));
      };
      permute([], stops);
      expect(planRoute(depot, stops).km).toBeCloseTo(best, 6);
    }
  });
  it("keeps the heuristic within 5% of optimal", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const stops = scatter(10, seed);
      const pts = [depot, ...stops];
      const d = pts.map((a) => pts.map((b) => haversineKm(a, b)));
      const len = (t: number[]) => routeKm(depot, t.map((i) => pts[i]!));
      expect(len(localSearch(d))).toBeLessThanOrEqual(len(heldKarp(d)) * 1.05);
    }
  });
  it("visits every stop once on a big day, quickly", () => {
    const start = performance.now();
    const r = planRoute(depot, scatter(40, 3));
    expect(r.method).toBe("heuristic");
    expect([...r.order].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
