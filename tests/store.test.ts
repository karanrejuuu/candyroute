import { beforeEach, describe, expect, it } from "vitest";
import { Db } from "@/lib/db";
import { Store } from "@/lib/store";
import { addDays, instantOf } from "@/lib/time";

let now: Date;
let store: Store;
let shop: number;
const today = "2026-12-20";
const later = (days: number, time = "10:00") => { now = instantOf(addDays(today, days), time); };
const req = (n = 1) => `request-${n}-abcdef`;

beforeEach(() => {
  later(0);
  store = new Store(new Db(":memory:"), () => now);
  shop = store.addShop({ name: "Test Stores", phone: "+91 90000 00001", lat: 18.5, lng: 73.8 });
  store.moveStock({ productId: 1, mode: "received", qty: 100 });
  store.moveStock({ productId: 2, mode: "received", qty: 100 });
});

describe("a full delivery cycle", () => {
  it("call, order, deliver, get paid", () => {
    const { deliveryId } = store.logCall({
      shopId: shop, outcome: "answered", counts: [{ productId: 1, qty: 3 }, { productId: 2, qty: 0 }],
      order: [{ productId: 1, qty: 20 }, { productId: 2, qty: 10 }],
    });
    expect(store.delivery(deliveryId!)).toMatchObject({ dueOn: "2026-12-21", status: "planned" });
    expect(store.warehouse()[0]).toMatchObject({ onHand: 100, promised: 20 });

    later(1);
    store.markDelivered(deliveryId!, {
      requestId: req(), items: [{ productId: 1, qty: 20 }, { productId: 2, qty: 10 }], counts: [{ productId: 1, qty: 1 }], paidPaise: 100_000,
    });
    // 20 x Rs 40 + 10 x Rs 50 = Rs 1300, less Rs 1000 paid.
    expect(store.view(shop)).toMatchObject({ balancePaise: 30_000, open: null });
    expect(store.warehouse().map((w) => [w.onHand, w.promised])).toEqual([[80, 0], [90, 0]]);
    expect(store.view(shop).forecasts[0]!.stockNow).toBeCloseTo(21);

    store.addPayment({ requestId: req(2), shopId: shop, amountPaise: 30_000, method: "upi" });
    expect(store.view(shop).balancePaise).toBe(0);
  });

  it("applies a resent delivery only once", () => {
    const id = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 10 }] });
    const body = { requestId: req(), items: [{ productId: 1, qty: 10 }], paidPaise: 5_000 };
    expect(store.markDelivered(id, body)).toEqual({ repeated: false });
    expect(store.markDelivered(id, body)).toEqual({ repeated: true });
    expect(store.view(shop).balancePaise).toBe(35_000);
    expect(store.warehouse()[0]!.onHand).toBe(90);
    expect(() => store.markDelivered(id, { ...body, requestId: req(2) })).toThrow(/already delivered/);
  });

  it("applies a resent payment only once", () => {
    const pay = { requestId: req(), shopId: shop, amountPaise: 100, method: "cash" as const };
    store.addPayment(pay);
    expect(store.addPayment(pay)).toEqual({ repeated: true });
    expect(store.view(shop).balancePaise).toBe(-100);
  });

  it("keeps the agreed price when the list price changes", () => {
    const id = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 10 }] });
    store.updateProduct({ id: 1, name: "Ginger candy", pricePaise: 9900, packSize: 5 });
    store.markDelivered(id, { requestId: req(), items: [{ productId: 1, qty: 10 }] });
    expect(store.view(shop).balancePaise).toBe(40_000);
  });

  it("rolls everything back if any part fails", () => {
    const id = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 10 }] });
    expect(() => store.markDelivered(id, { requestId: req(), items: [{ productId: 1, qty: 5 }, { productId: 99, qty: 5 }] })).toThrow();
    expect(store.delivery(id)).toMatchObject({ status: "planned", items: [{ qty: 10 }] });
    expect(store.warehouse()[0]!.onHand).toBe(100);
  });

  it("uses the time it happened when the phone was offline, but not a wrong clock", () => {
    const at = now.toISOString();
    const a = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 1 }] });
    later(0, "18:00");
    store.markDelivered(a, { requestId: req(1), items: [{ productId: 1, qty: 1 }], at });
    expect(store.delivery(a).deliveredAt).toBe(at);
    const b = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 1 }] });
    store.markDelivered(b, { requestId: req(2), items: [{ productId: 1, qty: 1 }], at: "2030-01-01T00:00:00Z" });
    expect(store.delivery(b).deliveredAt).toBe(now.toISOString());
  });
});

describe("orders", () => {
  it("replaces the open order instead of sending the van twice", () => {
    const a = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 10 }] });
    const b = store.addOrder({ shopId: shop, dueOn: "2026-12-22", items: [{ productId: 2, qty: 5 }] });
    expect(b).toBe(a);
    expect(store.delivery(a)).toMatchObject({ dueOn: "2026-12-22", items: [{ productId: 2, qty: 5 }] });
  });
  it("rejects empty orders, past dates and repeated products", () => {
    expect(() => store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 0 }] })).toThrow();
    expect(() => store.addOrder({ shopId: shop, dueOn: "2026-12-19", items: [{ productId: 1, qty: 5 }] })).toThrow();
    expect(() => store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 5 }, { productId: 1, qty: 5 }] })).toThrow();
  });
});

describe("call queue", () => {
  const queue = () => store.callQueue().map((t) => t.kind);
  it("asks about new shops, then stays quiet once stocked", () => {
    expect(queue()).toEqual(["new"]);
    store.logCall({ shopId: shop, outcome: "answered", counts: [{ productId: 1, qty: 60 }, { productId: 2, qty: 60 }] });
    later(1);
    expect(queue()).toEqual([]);
    later(40);
    expect(queue()).toEqual(["out"]);
  });
  it("respects a promised call-back and brings it up on the day", () => {
    store.logCall({ shopId: shop, outcome: "answered", counts: [{ productId: 1, qty: 0 }], callbackAt: instantOf("2026-12-23", "17:00").toISOString(), note: "Owner is away" });
    later(1);
    expect(queue()).toEqual([]);
    later(3);
    expect(store.callQueue()[0]).toMatchObject({ kind: "callback", reason: "Owner is away" });
    store.logCall({ shopId: shop, outcome: "no_answer" });
    expect(queue()).toEqual(["callback"]);
    store.logCall({ shopId: shop, outcome: "answered", counts: [{ productId: 1, qty: 0 }] });
    expect(queue()).toEqual([]);
  });
  it("offers a retry after no answer", () => {
    store.logCall({ shopId: shop, outcome: "answered", counts: [{ productId: 1, qty: 0 }, { productId: 2, qty: 0 }] });
    later(1);
    expect(queue()).toEqual(["out"]);
    store.logCall({ shopId: shop, outcome: "no_answer" });
    expect(queue()).toEqual(["retry"]);
  });
  it("does not call a shop whose delivery is on its way", () => {
    store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 5 }] });
    expect(queue()).toEqual([]);
  });
  it("refuses contradictory call records", () => {
    expect(() => store.logCall({ shopId: shop, outcome: "no_answer", order: [{ productId: 1, qty: 5 }] })).toThrow(/Nobody answered/);
    expect(() => store.logCall({ shopId: shop, outcome: "answered", callbackAt: "2020-01-01T00:00:00Z" })).toThrow(/future/);
    expect(store.history(shop)).toEqual([]);
  });
});

describe("the day's round", () => {
  it("includes late deliveries, orders them, and totals the load", () => {
    const far = store.addShop({ name: "Far", lat: 18.7, lng: 73.9 });
    const nowhere = store.addShop({ name: "No pin" });
    for (const s of [far, shop, nowhere]) store.addOrder({ shopId: s, dueOn: today, items: [{ productId: 1, qty: 5 }] });
    later(1);
    expect(store.round()).toMatchObject({ planned: false, load: [{ qty: 15 }, { qty: 0 }] });
    expect(store.optimiseRound()).toMatchObject({ unplaced: 1, method: "exact" });
    const r = store.round();
    expect(r.planned).toBe(true);
    expect(r.stops.map((s) => s.position)).toEqual([1, 2, 3]);
    expect(r.stops[2]!.shop.name).toBe("No pin");
  });
});

describe("shops", () => {
  it("imports a list and reports what it skipped", () => {
    const r = store.importShops([{ name: "A", phone: "9000000002" }, { name: "Test Stores", phone: "9000000001" }, { name: "" }, { name: "B", phone: "abc" }]);
    expect(r.added).toBe(1);
    expect(r.skipped.map((s) => s.row)).toEqual([2, 3, 4]);
  });
  it("will not hide a shop with an open order", () => {
    const id = store.addOrder({ shopId: shop, dueOn: today, items: [{ productId: 1, qty: 5 }] });
    expect(() => store.setShopActive(shop, false)).toThrow(/open order/);
    store.cancelDelivery(id);
    store.setShopActive(shop, false);
    expect(store.views()).toEqual([]);
    expect(store.views(true)).toHaveLength(1);
  });
  it("recounts the warehouse to an exact figure", () => {
    store.moveStock({ productId: 1, mode: "recount", qty: 37 });
    expect(store.warehouse()[0]!.onHand).toBe(37);
  });
});
