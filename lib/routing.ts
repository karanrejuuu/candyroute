export interface Point {
  lat: number;
  lng: number;
}
export interface Stop extends Point {
  id: number;
}
export interface Route {
  order: number[];
  km: number;
  method: "exact" | "heuristic";
}

/** Streets are longer than straight lines. 1.35 is a common urban detour factor. */
export const ROAD_FACTOR = 1.35;
const EXACT_LIMIT = 11;

export function haversineKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Shortest round trip from the depot through every stop and back. */
export function planRoute(depot: Point, stops: Stop[]): Route {
  if (stops.length === 0) return { order: [], km: 0, method: "exact" };
  const pts: Point[] = [depot, ...stops];
  const d = pts.map((a) => pts.map((b) => haversineKm(a, b)));
  const exact = stops.length <= EXACT_LIMIT;
  const tour = exact ? heldKarp(d) : localSearch(d);
  return {
    order: tour.map((i) => stops[i - 1]!.id),
    km: tourLength(d, tour) * ROAD_FACTOR,
    method: exact ? "exact" : "heuristic",
  };
}

export function routeKm(depot: Point, ordered: Point[]): number {
  let km = 0;
  let prev = depot;
  for (const p of [...ordered, depot]) {
    km += haversineKm(prev, p);
    prev = p;
  }
  return km * ROAD_FACTOR;
}

function tourLength(d: number[][], tour: number[]): number {
  let sum = 0;
  let prev = 0;
  for (const i of tour) {
    sum += d[prev]![i]!;
    prev = i;
  }
  return sum + d[prev]![0]!;
}

/** Held-Karp dynamic programme: provably optimal, O(n^2 2^n). */
export function heldKarp(d: number[][]): number[] {
  const n = d.length - 1;
  const size = 1 << n;
  const cost = new Float64Array(size * n).fill(Infinity);
  const from = new Int8Array(size * n).fill(-1);
  for (let j = 0; j < n; j++) cost[(1 << j) * n + j] = d[0]![j + 1]!;
  for (let mask = 1; mask < size; mask++) {
    for (let j = 0; j < n; j++) {
      const c = cost[mask * n + j]!;
      if (c === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const next = (mask | (1 << k)) * n + k;
        const via = c + d[j + 1]![k + 1]!;
        if (via < cost[next]!) {
          cost[next] = via;
          from[next] = j;
        }
      }
    }
  }
  let mask = size - 1;
  let best = 0;
  for (let j = 1; j < n; j++) {
    if (cost[mask * n + j]! + d[j + 1]![0]! < cost[mask * n + best]! + d[best + 1]![0]!) best = j;
  }
  const tour: number[] = [];
  for (let j = best; j !== -1; ) {
    tour.push(j + 1);
    const prev = from[mask * n + j]!;
    mask ^= 1 << j;
    j = prev;
  }
  return tour.reverse();
}

/** Nearest neighbour from several starts, each improved with 2-opt and or-opt moves. */
export function localSearch(d: number[][]): number[] {
  const n = d.length - 1;
  let best: number[] = [];
  let bestLen = Infinity;
  const starts = Array.from({ length: n }, (_, i) => i + 1)
    .sort((a, b) => d[0]![a]! - d[0]![b]!)
    .slice(0, 8);
  for (const start of starts) {
    const tour = improve(d, nearestNeighbour(d, start));
    const len = tourLength(d, tour);
    if (len < bestLen - 1e-9) {
      best = tour;
      bestLen = len;
    }
  }
  return best;
}

function nearestNeighbour(d: number[][], start: number): number[] {
  const left = new Set(Array.from({ length: d.length - 1 }, (_, i) => i + 1));
  const tour = [start];
  left.delete(start);
  while (left.size) {
    const here = tour.at(-1)!;
    let next = -1;
    for (const i of left) if (next === -1 || d[here]![i]! < d[here]![next]!) next = i;
    tour.push(next);
    left.delete(next);
  }
  return tour;
}

function improve(d: number[][], input: number[]): number[] {
  let tour = input;
  let len = tourLength(d, tour);
  for (let improved = true; improved; ) {
    improved = false;
    const tryTour = (candidate: number[]) => {
      const l = tourLength(d, candidate);
      if (l < len - 1e-9) {
        tour = candidate;
        len = l;
        improved = true;
      }
    };
    for (let i = 0; i < tour.length - 1; i++) {
      for (let j = i + 1; j < tour.length; j++) {
        tryTour([...tour.slice(0, i), ...tour.slice(i, j + 1).reverse(), ...tour.slice(j + 1)]);
      }
    }
    for (let seg = 1; seg <= 3; seg++) {
      for (let i = 0; i + seg <= tour.length; i++) {
        for (let j = 0; j <= tour.length - seg; j++) {
          const moved = tour.slice(i, i + seg);
          const rest = [...tour.slice(0, i), ...tour.slice(i + seg)];
          tryTour([...rest.slice(0, j), ...moved, ...rest.slice(j)]);
        }
      }
    }
  }
  return tour;
}
