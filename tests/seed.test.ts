import { expect, it } from "vitest";
import { Db } from "@/lib/db";
import { seedDemo } from "@/lib/seed";
import { Store } from "@/lib/store";

it("builds a believable demo day", () => {
  const end = new Date("2026-12-23T04:30:00Z");
  const db = new Db(":memory:");
  seedDemo(db, end);
  const s = new Store(db, () => end);
  const views = s.views();
  expect(views).toHaveLength(14);
  expect(s.round().stops.length).toBeGreaterThanOrEqual(4);
  expect(s.callQueue(views).length).toBeGreaterThan(0);
  expect(new Set(views.map((v) => v.level)).size).toBeGreaterThan(1);
  for (const w of s.warehouse()) expect(w.onHand).toBeGreaterThan(0);
  expect(s.totals("2026-10-01").soldPaise - s.totals("2026-10-01").collectedPaise).toBe([...s.balances().values()].reduce((a, b) => a + b, 0));
});
