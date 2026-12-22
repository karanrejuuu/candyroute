import { afterEach, describe, expect, it, vi } from "vitest";
import { checkPin, newSession, setPin, validSession } from "@/lib/auth";
import { dialable, whatsappUrl } from "@/lib/contact";
import { shopsFromCsv, toCsv } from "@/lib/csv";
import { Db } from "@/lib/db";
import { shelfSeries } from "@/lib/forecast";
import { parseLocation } from "@/lib/geo";
import { Store } from "@/lib/store";

describe("parseLocation", () => {
  it.each([
    ["18.5204, 73.8567", 18.5204, 73.8567],
    ["https://www.google.com/maps/place/X/@18.52,73.85,17z/data=!3m1!4b1!3d18.5211!4d73.8502", 18.5211, 73.8502],
    ["https://maps.google.com/?q=18.52%2C73.85", 18.52, 73.85],
    ["https://www.google.com/maps/@18.52,73.85,15z", 18.52, 73.85],
  ])("%s", (s, lat, lng) => expect(parseLocation(s)).toEqual({ lat, lng }));
  it.each(["https://maps.app.goo.gl/abc", "hello", "200, 20", "%E0%A4%A"])("rejects %s", (s) => expect(parseLocation(s)).toBeNull());
});

it("builds phone links for the ways people write numbers", () => {
  for (const p of ["9876543210", "098765 43210", "+91 98765-43210"]) expect(dialable(p)).toBe("919876543210");
  expect(whatsappUrl("", "hi")).toBeNull();
  expect(whatsappUrl("9876543210", "a & b")).toBe("https://wa.me/919876543210?text=a%20%26%20b");
});

describe("csv", () => {
  it("reads headers, quotes and spreadsheet paste", () => {
    expect(shopsFromCsv('Shop Name,Mobile,Address\n"Ram, Sons",9876543210,"1 ""A"" Rd"\n')).toEqual([{ name: "Ram, Sons", phone: "9876543210", address: '1 "A" Rd' }]);
    expect(shopsFromCsv("Ram\t9876543210\tCamp")).toEqual([{ name: "Ram", phone: "9876543210", area: "Camp" }]);
  });
  it("defuses formulas on the way out", () => expect(toCsv([["=1+1", -5, 'a"b']])).toBe(`'=1+1,-5,"a""b"`));
});

describe("PIN", () => {
  afterEach(() => vi.useRealTimers());
  it("signs in, rejects forgeries, and locks after five wrong tries", () => {
    vi.useFakeTimers();
    const s = new Store(new Db(":memory:"));
    expect(validSession(s, newSession(s))).toBe(false);
    expect(() => setPin(s, "123")).toThrow(/6 to 12/);
    setPin(s, "246810");
    expect(() => setPin(s, "111111")).toThrow(/already/);
    checkPin(s, "246810");
    const cookie = newSession(s);
    expect(validSession(s, cookie)).toBe(true);
    expect(validSession(s, `9${cookie}`)).toBe(false);
    for (let i = 0; i < 5; i++) expect(() => checkPin(s, "000000")).toThrow(/not right/);
    expect(() => checkPin(s, "246810")).toThrow(/Too many/);
    vi.advanceTimersByTime(31_000);
    checkPin(s, "246810");
    vi.advanceTimersByTime(61 * 86_400_000);
    expect(validSession(s, cookie)).toBe(false);
  });
});

it("shelfSeries is exact at counts and never negative", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const at = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const s = shelfSeries([{ kind: "count", at: at(20), qty: 10 }, { kind: "delivery", at: at(15), qty: 30 }, { kind: "count", at: at(10), qty: 20 }], 2, now, 30, 20);
  expect(s.past.map((p) => Math.round(p.level))).toEqual([10, 0, 30, 20]);
  expect(s.future.at(-1)!.level).toBe(0);
  expect(Math.min(...[...s.past, ...s.future].map((p) => p.level))).toBeGreaterThanOrEqual(0);
});
