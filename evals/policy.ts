/**
 * Does forecast-driven calling beat "ring everyone every N days"?
 *
 * SIMULATED shops with known true demand, so stock-outs can be counted exactly. This checks the
 * decision rule. It is not evidence about any real shop. Run: npm run eval:policy
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fitRate, forecast, pooledRate, toIntervals, type StockEvent } from "@/lib/forecast";
import { mulberry32, poisson } from "@/lib/random";
import { DAY_MS } from "@/lib/time";

const SHOPS = 40;
const DAYS = 180;
const WARMUP = 45;
const LEAD = 2;
const START = Date.parse("2026-01-01T04:30:00Z");
const PRIOR = 2.5;

export interface Result {
  policy: string;
  emptyDaysPct: number;
  lostSalesPct: number;
  callsPerShopMonth: number;
  dropsPerShopMonth: number;
  packsPerDrop: number;
}

type Policy = { name: string; everyDays?: number; tolerance?: number };

/**
 * `tuning` was used while developing the model; the others only for scoring. In `limitedShelf` a
 * shop takes at most 15 to 60 packs at a time, whatever its speed, because of shelf space or cash.
 */
export type World = "tuning" | "heldOut" | "limitedShelf";

function demandFactor(world: World, day: number, weekday: number): number {
  if (world === "tuning") {
    return ([0, 6].includes(weekday) ? 1.35 : 0.86) * (1 + 0.25 * Math.sin((day / 60) * Math.PI));
  }
  // A two-week festival spike, a quiet month, and stronger weekends.
  const season = day >= 80 && day < 94 ? 1.7 : day >= 120 && day < 150 ? 0.7 : 1;
  return ([0, 6].includes(weekday) ? 1.5 : 0.8) * season;
}

export function simulate(policy: Policy, seed: number, world: World): Result {
  // Separate streams: each policy faces the same shops and the same customers.
  const shopRand = mulberry32(seed);
  const shops = Array.from({ length: SHOPS }, (_, i) => ({
    base: 0.6 + shopRand() ** 2 * 7,
    noise: mulberry32(seed * 1000 + i),
    phase: Math.floor(shopRand() * 14),
    shelf: 25,
    cap: world === "limitedShelf" ? 15 + 5 * Math.floor(shopRand() * 10) : Infinity,
    events: [] as StockEvent[],
    arriving: null as { day: number; qty: number } | null,
  }));
  let empty = 0, lost = 0, demandTotal = 0, calls = 0, drops = 0, packs = 0, shopDays = 0;

  for (let day = 0; day < DAYS; day++) {
    const now = new Date(START + day * DAY_MS);
    const at = now.toISOString();
    const measured = day >= WARMUP;
    const prior = pooledRate(shops.map((s) => toIntervals(s.events)), PRIOR, now);

    for (const s of shops) {
      if (s.arriving?.day === day) {
        s.events.push({ kind: "count", at, qty: s.shelf }, { kind: "delivery", at, qty: s.arriving.qty });
        s.shelf += s.arriving.qty;
        if (measured) { drops++; packs += s.arriving.qty; }
        s.arriving = null;
      }

      const rate = fitRate(toIntervals(s.events), prior, now);
      const f = forecast(s.events, rate, now, {
        leadDays: LEAD, riskTolerance: policy.tolerance ?? 0.2, coverDays: 14, packSize: 5,
      });
      const due = policy.everyDays
        ? (day + s.phase) % policy.everyDays === 0
        : f.callBy !== null && f.callBy <= at.slice(0, 10);
      if (due && !s.arriving) {
        if (measured) calls++;
        s.events.push({ kind: "count", at, qty: s.shelf });
        // Same ordering rule for every policy, so only the *timing* of calls differs.
        const g = forecast(s.events, fitRate(toIntervals(s.events), prior, now), now, {
          leadDays: LEAD, riskTolerance: policy.tolerance ?? 0.2, coverDays: 14, packSize: 5,
        });
        // Order if waiting for the next call would be too late. A fixed schedule knows when that is;
        // the forecast policy asks the same question the app does, with the fresh count.
        const low = policy.everyDays
          ? s.shelf < g.perDay * (LEAD + policy.everyDays) * 1.3
          : g.orderNow;
        if (low && g.suggestedQty > 0) s.arriving = { day: day + LEAD, qty: Math.min(g.suggestedQty, s.cap) };
      }

      const demand = poisson(s.base * demandFactor(world, day, now.getUTCDay()), s.noise);
      const sold = Math.min(demand, s.shelf);
      s.shelf -= sold;
      if (measured) {
        shopDays++;
        demandTotal += demand;
        lost += demand - sold;
        if (s.shelf === 0) empty++;
      }
    }
  }
  return {
    policy: policy.name,
    emptyDaysPct: (100 * empty) / shopDays,
    lostSalesPct: (100 * lost) / demandTotal,
    callsPerShopMonth: (calls / shopDays) * 30,
    dropsPerShopMonth: (drops / shopDays) * 30,
    packsPerDrop: packs / Math.max(1, drops),
  };
}

export const POLICIES: Policy[] = [
  { name: "Call every 14 days", everyDays: 14 },
  { name: "Call every 7 days", everyDays: 7 },
  { name: "Call every 10 days", everyDays: 10 },
  { name: "Forecast (20% risk)", tolerance: 0.2 },
  { name: "Forecast (10% risk)", tolerance: 0.1 },
  { name: "Forecast (5% risk)", tolerance: 0.05 },
];

export function average(policy: Policy, seeds: number[], world: World): Result {
  const runs = seeds.map((s) => simulate(policy, s, world));
  const mean = (k: "emptyDaysPct" | "lostSalesPct" | "callsPerShopMonth" | "dropsPerShopMonth" | "packsPerDrop") =>
    runs.reduce((t, r) => t + r[k], 0) / runs.length;
  return {
    policy: policy.name,
    emptyDaysPct: mean("emptyDaysPct"),
    lostSalesPct: mean("lostSalesPct"),
    callsPerShopMonth: mean("callsPerShopMonth"),
    dropsPerShopMonth: mean("dropsPerShopMonth"),
    packsPerDrop: mean("packsPerDrop"),
  };
}

const SEEDS: Record<World, number[]> = { tuning: [1, 2, 3, 4], heldOut: [101, 102, 103, 104], limitedShelf: [201, 202, 203, 204] };
const file = fileURLToPath(import.meta.url);

if (process.argv[1] === file) {
  const [, , only, onlyWorld] = process.argv;
  if (only !== undefined) {
    const world = onlyWorld as World;
    console.log(JSON.stringify(average(POLICIES[Number(only)]!, SEEDS[world], world)));
  } else {
    // One process per policy and world: they are independent, so they run side by side.
    const run = promisify(execFile);
    const worlds: World[] = ["tuning", "heldOut", "limitedShelf"];
    const tables = await Promise.all(
      worlds.map((w) =>
        Promise.all(POLICIES.map((_, i) => run(process.execPath, ["--import", "tsx", file, String(i), w]))),
      ),
    );
    worlds.forEach((w, k) => {
      console.log(`\nSIMULATED, ${w}: ${SHOPS} shops, ${DAYS - WARMUP} measured days, ${SEEDS[w].length} seeds`);
      console.table(
        tables[k]!.map((r) => JSON.parse(r.stdout) as Result).map((r) => ({
          policy: r.policy,
          "days empty %": +r.emptyDaysPct.toFixed(1),
          "lost sales %": +r.lostSalesPct.toFixed(1),
          "calls/shop/month": +r.callsPerShopMonth.toFixed(1),
          "deliveries/shop/month": +r.dropsPerShopMonth.toFixed(1),
          "packs/drop": +r.packsPerDrop.toFixed(0),
        })),
      );
    });
  }
}
