import type { z } from "zod";
import type { Db } from "./db";
import { fitRate, forecast, pooledRate, toIntervals, type Forecast, type StockEvent } from "./forecast";
import * as input from "./inputs";
import { planRoute, routeKm } from "./routing";
import { addDays, dayDiff, dayOf } from "./time";

/** A problem the person can fix. Its message is safe to show. */
export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface Product { id: number; name: string; pricePaise: number; packSize: number; defaultPerDay: number; colour: string }
export interface Shop {
  id: number; name: string; owner: string; phone: string; area: string; address: string;
  lat: number | null; lng: number | null; language: "en" | "hi"; notes: string; active: number; createdAt: string;
}
export interface Line { productId: number; qty: number; pricePaise: number }
export interface Delivery {
  id: number; shopId: number; dueOn: string; status: "planned" | "delivered" | "cancelled";
  position: number | null; deliveredAt: string | null; note: string; items: Line[];
}
export interface Settings {
  businessName: string; depotLat: number; depotLng: number; leadDays: number; coverDays: number; riskTolerance: number;
}
export type Level = "out" | "soon" | "ok" | "unknown";
export interface ProductForecast extends Forecast { product: Product }
export interface ShopView extends Shop {
  forecasts: ProductForecast[]; balancePaise: number; open: Delivery | null; level: Level;
}
export interface CallTask {
  shop: ShopView;
  kind: "callback" | "out" | "retry" | "low" | "new";
  reason: string;
  dueAt: string | null;
  score: number;
}

const DEFAULTS: Settings = {
  businessName: "My candy business", depotLat: 18.5074, depotLng: 73.8077, leadDays: 1, coverDays: 14, riskTolerance: 0.05,
};
const PRODUCT = "id, name, price_paise AS pricePaise, pack_size AS packSize, default_per_day AS defaultPerDay, colour";
const SHOP = "id, name, owner, phone, area, address, lat, lng, language, notes, active, created_at AS createdAt";
const DELIVERY = "id, shop_id AS shopId, due_on AS dueOn, status, position, delivered_at AS deliveredAt, note";

export class Store {
  constructor(readonly db: Db, private readonly clock: () => Date = () => new Date()) {}

  now() { return this.clock(); }
  today() { return dayOf(this.clock()); }
  private stamp() { return this.clock().toISOString(); }

  // ---- settings and products -------------------------------------------------------------

  setting(key: string): string | undefined {
    return this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value;
  }
  setSetting(key: string, value: string) {
    this.db.run("INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }
  settings(): Settings {
    const saved = this.setting("business");
    return { ...DEFAULTS, ...(saved ? (JSON.parse(saved) as Partial<Settings>) : {}) };
  }
  saveSettings(raw: Settings) {
    this.setSetting("business", JSON.stringify(input.settingsInput.parse(raw)));
  }
  isConfigured() { return this.setting("business") !== undefined; }

  products(): Product[] { return this.db.all(`SELECT ${PRODUCT} FROM products ORDER BY id`); }

  updateProduct(raw: z.input<typeof input.productInput>) {
    const p = input.productInput.parse(raw);
    const { changes } = this.db.run(
      "UPDATE products SET name = ?, price_paise = ?, pack_size = ? WHERE id = ?", p.name, p.pricePaise, p.packSize, p.id,
    );
    if (!changes) throw new UserError("That product does not exist", 404);
  }

  warehouse(): { product: Product; onHand: number; promised: number }[] {
    const sum = (sql: string) =>
      new Map(this.db.all<{ id: number; q: number }>(sql).map((r) => [r.id, r.q]));
    const hand = sum("SELECT product_id AS id, SUM(qty) AS q FROM stock_moves GROUP BY product_id");
    const promised = sum(
      "SELECT product_id AS id, SUM(qty) AS q FROM delivery_items JOIN deliveries d ON d.id = delivery_id WHERE d.status = 'planned' GROUP BY product_id",
    );
    return this.products().map((product) => ({
      product, onHand: hand.get(product.id) ?? 0, promised: promised.get(product.id) ?? 0,
    }));
  }

  moveStock(raw: z.input<typeof input.stockInput>) {
    const m = input.stockInput.parse(raw);
    this.db.tx(() => {
      const row = this.warehouse().find((w) => w.product.id === m.productId);
      if (!row) throw new UserError("That product does not exist", 404);
      const change = m.mode === "received" ? m.qty : m.qty - row.onHand;
      if (change === 0) return;
      this.db.run("INSERT INTO stock_moves (product_id, qty, reason, at) VALUES (?, ?, ?, ?)", m.productId, change, m.mode, this.stamp());
    });
  }

  // ---- shops -----------------------------------------------------------------------------

  shop(id: number): Shop {
    const s = this.db.get<Shop>(`SELECT ${SHOP} FROM shops WHERE id = ?`, id);
    if (!s) throw new UserError("That shop does not exist", 404);
    return s;
  }

  addShop(raw: z.input<typeof input.shopInput>): number {
    const s = input.shopInput.parse(raw);
    return this.db.run(
      `INSERT INTO shops (name, owner, phone, area, address, lat, lng, language, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      s.name, s.owner, s.phone, s.area, s.address, s.lat, s.lng, s.language, s.notes, this.stamp(),
    ).id;
  }

  updateShop(id: number, raw: z.input<typeof input.shopInput>) {
    const s = input.shopInput.parse(raw);
    this.shop(id);
    this.db.run(
      "UPDATE shops SET name = ?, owner = ?, phone = ?, area = ?, address = ?, lat = ?, lng = ?, language = ?, notes = ? WHERE id = ?",
      s.name, s.owner, s.phone, s.area, s.address, s.lat, s.lng, s.language, s.notes, id,
    );
  }

  /** Hides a shop from daily lists. History and money owed are kept. */
  setShopActive(id: number, active: boolean) {
    this.db.tx(() => {
      this.shop(id);
      if (!active && this.openDelivery(id)) throw new UserError("Deliver or cancel the open order first", 409);
      this.db.run("UPDATE shops SET active = ? WHERE id = ?", active ? 1 : 0, id);
    });
  }

  importShops(rows: unknown[]): { added: number; skipped: { row: number; reason: string }[] } {
    return this.db.tx(() => {
      const seen = new Set(
        this.db.all<Shop>(`SELECT ${SHOP} FROM shops`).map((s) => `${s.name.toLowerCase()}|${digits(s.phone)}`),
      );
      const skipped: { row: number; reason: string }[] = [];
      let added = 0;
      rows.forEach((raw, i) => {
        const parsed = input.shopInput.safeParse(raw);
        if (!parsed.success) {
          skipped.push({ row: i + 1, reason: parsed.error.issues[0]?.message ?? "Could not read this row" });
          return;
        }
        const key = `${parsed.data.name.toLowerCase()}|${digits(parsed.data.phone)}`;
        if (seen.has(key)) {
          skipped.push({ row: i + 1, reason: "Already in your list" });
          return;
        }
        seen.add(key);
        this.addShop(parsed.data);
        added++;
      });
      return { added, skipped };
    });
  }

  /** Every active shop with its forecast, balance and open order. */
  views(includeInactive = false): ShopView[] {
    const now = this.now();
    const settings = this.settings();
    const products = this.products();
    const shops = this.db.all<Shop>(`SELECT ${SHOP} FROM shops ORDER BY name COLLATE NOCASE`);
    const events = this.stockEvents();
    const balances = this.balances();
    const open = new Map(this.deliveries("status = 'planned'").map((d) => [d.shopId, d]));

    const byProduct = products.map((product) => {
      const intervals = new Map(shops.map((s) => [s.id, toIntervals(events.get(`${s.id}:${product.id}`) ?? [])]));
      return { product, intervals, prior: pooledRate([...intervals.values()], product.defaultPerDay, now) };
    });

    return shops.filter((s) => includeInactive || s.active).map((s) => {
      const forecasts = byProduct.map(({ product, intervals, prior }) => ({
        product,
        ...forecast(events.get(`${s.id}:${product.id}`) ?? [], fitRate(intervals.get(s.id)!, prior, now), now, {
          leadDays: settings.leadDays, riskTolerance: settings.riskTolerance, coverDays: settings.coverDays, packSize: product.packSize,
        }),
      }));
      return {
        ...s, forecasts, balancePaise: balances.get(s.id) ?? 0, open: open.get(s.id) ?? null, level: levelOf(forecasts, dayOf(now)),
      };
    });
  }

  view(id: number): ShopView {
    this.shop(id);
    return this.views(true).find((v) => v.id === id)!;
  }

  private stockEvents(): Map<string, StockEvent[]> {
    const map = new Map<string, StockEvent[]>();
    const push = (key: string, e: StockEvent) => {
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    };
    for (const r of this.db.all<{ shop: number; product: number; qty: number; at: string }>(
      "SELECT shop_id AS shop, product_id AS product, qty, at FROM stock_counts",
    )) push(`${r.shop}:${r.product}`, { kind: "count", at: r.at, qty: r.qty });
    for (const r of this.db.all<{ shop: number; product: number; qty: number; at: string }>(
      `SELECT d.shop_id AS shop, i.product_id AS product, i.qty, d.delivered_at AS at
       FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id WHERE d.status = 'delivered' AND i.qty > 0`,
    )) push(`${r.shop}:${r.product}`, { kind: "delivery", at: r.at, qty: r.qty });
    return map;
  }

  stockEventsFor(shopId: number, productId: number): StockEvent[] {
    return (this.stockEvents().get(`${shopId}:${productId}`) ?? []).sort((a, b) => a.at.localeCompare(b.at));
  }

  /** Positive means the shop owes money. */
  balances(): Map<number, number> {
    const map = new Map<number, number>();
    for (const r of this.db.all<{ shop: number; amount: number }>(
      `SELECT shop, SUM(amount) AS amount FROM (
         SELECT d.shop_id AS shop, i.qty * i.price_paise AS amount
           FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id WHERE d.status = 'delivered'
         UNION ALL SELECT shop_id, -amount_paise FROM payments
       ) GROUP BY shop`,
    )) map.set(r.shop, r.amount);
    return map;
  }

  // ---- calls -----------------------------------------------------------------------------

  callQueue(views = this.views()): CallTask[] {
    const now = this.now();
    const today = dayOf(now);
    const callbacks = new Map(
      this.db.all<{ shopId: number; dueAt: string; reason: string }>(
        "SELECT shop_id AS shopId, due_at AS dueAt, reason FROM callbacks WHERE done_at IS NULL",
      ).map((c) => [c.shopId, c]),
    );
    const lastCall = new Map(
      this.db.all<{ shopId: number; at: string; outcome: string }>(
        "SELECT shop_id AS shopId, at, outcome FROM calls WHERE id IN (SELECT MAX(id) FROM calls GROUP BY shop_id)",
      ).map((c) => [c.shopId, c]),
    );

    const tasks: CallTask[] = [];
    for (const shop of views) {
      const cb = callbacks.get(shop.id);
      if (cb) {
        // They told us when to ring. Respect it, whatever the forecast says.
        if (dayOf(cb.dueAt) <= today) {
          tasks.push({ shop, kind: "callback", reason: cb.reason || "Asked you to call back", dueAt: cb.dueAt, score: 1000 + Math.min(99, dayDiff(dayOf(cb.dueAt), today)) });
        }
        continue;
      }
      if (shop.open) continue; // Stock is already on its way.
      const last = lastCall.get(shop.id);
      const calledToday = last !== undefined && dayOf(last.at) === today;
      if (calledToday && last.outcome === "answered") continue;

      const never = shop.forecasts.every((f) => f.callBy === today && f.runsOutOn === null && f.lastCountAt === null);
      if (never) {
        tasks.push({ shop, kind: "new", reason: "No stock count yet. Ask what they have.", dueAt: null, score: 100 });
        continue;
      }
      const due = shop.forecasts.filter((f) => f.callBy !== null && f.callBy <= today);
      if (due.length === 0) continue;

      const worst = [...due].sort((a, b) => b.emptyNow - a.emptyNow || (a.runsOutOn ?? "9").localeCompare(b.runsOutOn ?? "9"))[0]!;
      const out = worst.emptyNow >= 0.5;
      const retry = calledToday && last.outcome === "no_answer";
      const reason = out
        ? `${worst.product.name} has probably run out`
        : worst.runsOutOn
          ? `${worst.product.name} likely to finish ${relativeDay(worst.runsOutOn, today)}`
          : `${worst.product.name} is getting low`;
      const lostPerDay = due.reduce((t, f) => t + f.perDay * f.product.pricePaise * Math.max(f.emptyNow, 0.1), 0);
      tasks.push({
        shop, dueAt: null,
        kind: retry ? "retry" : out ? "out" : "low",
        reason: retry ? `No answer earlier today. ${reason}` : reason,
        // Bigger expected loss first. Someone who did not pick up moves below the rest of their group.
        score: (out ? 500 : 200) + Math.min(250, lostPerDay / 100) - (retry ? 150 : 0),
      });
    }
    return tasks.sort((a, b) => b.score - a.score || a.shop.name.localeCompare(b.shop.name));
  }

  /** Saves everything learned on one call together, or nothing. */
  logCall(raw: CallInputRaw): { callId: number; deliveryId: number | null } {
    const c = input.callInput.parse(raw);
    return this.db.tx(() => {
      const shop = this.shop(c.shopId);
      const at = this.stamp();
      const order = c.order.filter((l) => l.qty > 0);
      if (c.outcome === "no_answer" && (c.counts.length || order.length)) {
        throw new UserError("Nobody answered, so there cannot be a stock count or an order");
      }
      if (c.callbackAt && Date.parse(c.callbackAt) <= this.now().getTime()) throw new UserError("Pick a call-back time in the future");

      const { id: callId } = this.db.run("INSERT INTO calls (shop_id, at, outcome, note) VALUES (?, ?, ?, ?)", shop.id, at, c.outcome, c.note);
      for (const l of c.counts) this.count(shop.id, l.productId, l.qty, at, "call");
      // Someone who did not pick up still needs their promised call-back.
      if (c.outcome === "answered" || c.callbackAt) this.closeCallback(shop.id);
      if (c.callbackAt) this.setCallback({ shopId: shop.id, dueAt: c.callbackAt, reason: c.note });
      const deliveryId = order.length
        ? this.addOrder({ shopId: shop.id, dueOn: c.deliverOn ?? addDays(this.today(), this.settings().leadDays), items: order })
        : null;
      return { callId, deliveryId };
    });
  }

  setCallback(raw: z.input<typeof input.callbackInput>) {
    const c = input.callbackInput.parse(raw);
    this.db.tx(() => {
      this.shop(c.shopId);
      this.closeCallback(c.shopId);
      this.db.run("INSERT INTO callbacks (shop_id, due_at, reason) VALUES (?, ?, ?)", c.shopId, new Date(c.dueAt).toISOString(), c.reason);
    });
  }
  private closeCallback(shopId: number) {
    this.db.run("UPDATE callbacks SET done_at = ? WHERE shop_id = ? AND done_at IS NULL", this.stamp(), shopId);
  }
  openCallback(shopId: number) {
    return this.db.get<{ dueAt: string; reason: string }>(
      "SELECT due_at AS dueAt, reason FROM callbacks WHERE shop_id = ? AND done_at IS NULL", shopId,
    ) ?? null;
  }

  private count(shopId: number, productId: number, qty: number, at: string, source: "call" | "visit") {
    this.product(productId);
    this.db.run("INSERT INTO stock_counts (shop_id, product_id, qty, at, source) VALUES (?, ?, ?, ?, ?)", shopId, productId, qty, at, source);
  }
  private product(id: number): Product {
    const p = this.products().find((x) => x.id === id);
    if (!p) throw new UserError("That product does not exist", 404);
    return p;
  }

  // ---- deliveries ------------------------------------------------------------------------

  deliveries(where: string, ...args: (string | number)[]): Delivery[] {
    const rows = this.db.all<Omit<Delivery, "items">>(`SELECT ${DELIVERY} FROM deliveries WHERE ${where}`, ...args);
    if (!rows.length) return [];
    const items = new Map<number, Line[]>();
    for (const r of this.db.all<Line & { deliveryId: number }>(
      `SELECT delivery_id AS deliveryId, product_id AS productId, qty, price_paise AS pricePaise FROM delivery_items
       WHERE delivery_id IN (${rows.map(() => "?").join(",")}) ORDER BY product_id`, ...rows.map((r) => r.id),
    )) {
      const { deliveryId, ...line } = r;
      items.set(deliveryId, [...(items.get(deliveryId) ?? []), line]);
    }
    return rows.map((r) => ({ ...r, items: items.get(r.id) ?? [] }));
  }
  delivery(id: number): Delivery {
    const d = this.deliveries("id = ?", id)[0];
    if (!d) throw new UserError("That delivery does not exist", 404);
    return d;
  }
  openDelivery(shopId: number): Delivery | null {
    return this.deliveries("shop_id = ? AND status = 'planned'", shopId)[0] ?? null;
  }

  /** Creates the shop's open order, or replaces its date and quantities if there already is one. */
  addOrder(raw: z.input<typeof input.orderInput>): number {
    const o = input.orderInput.parse(raw);
    const items = o.items.filter((l) => l.qty > 0);
    if (!items.length) throw new UserError("Add at least one packet to the order");
    if (o.dueOn < this.today()) throw new UserError("The delivery date has already passed");
    return this.db.tx(() => {
      if (!this.shop(o.shopId).active) throw new UserError("That shop is hidden. Bring it back first.", 409);
      const existing = this.openDelivery(o.shopId);
      let id: number;
      if (existing) {
        id = existing.id;
        this.db.run("UPDATE deliveries SET due_on = ?, position = NULL WHERE id = ?", o.dueOn, id);
        this.db.run("DELETE FROM delivery_items WHERE delivery_id = ?", id);
      } else {
        id = this.db.run("INSERT INTO deliveries (shop_id, due_on, created_at) VALUES (?, ?, ?)", o.shopId, o.dueOn, this.stamp()).id;
      }
      for (const l of items) {
        this.db.run("INSERT INTO delivery_items VALUES (?, ?, ?, ?)", id, l.productId, l.qty, this.product(l.productId).pricePaise);
      }
      return id;
    });
  }

  cancelDelivery(id: number) {
    this.db.tx(() => {
      if (this.delivery(id).status !== "planned") throw new UserError("Only an open order can be cancelled", 409);
      this.db.run("UPDATE deliveries SET status = 'cancelled', position = NULL WHERE id = ?", id);
    });
  }

  /**
   * Marks a delivery done: shelf count, packs handed over, warehouse stock and payment, together.
   * Safe to send twice. The phone may resend after losing signal, and `requestId` makes the repeat a no-op.
   */
  markDelivered(id: number, raw: z.input<typeof input.deliveredInput>): { repeated: boolean } {
    const m = input.deliveredInput.parse(raw);
    return this.db.tx(() => {
      const seen = this.db.get<{ id: number }>("SELECT id FROM deliveries WHERE request_id = ?", m.requestId);
      if (seen) {
        if (seen.id !== id) throw new UserError("That request was already used for another delivery", 409);
        return { repeated: true };
      }
      const d = this.delivery(id);
      if (d.status !== "planned") throw new UserError(`This delivery is already ${d.status}`, 409);
      const now = this.now().getTime();
      const claimed = m.at ? Date.parse(m.at) : now;
      // Trust the phone's clock only within the last week and never in the future.
      const at = new Date(claimed > now || claimed < now - 7 * 86_400_000 ? now : claimed).toISOString();
      const given = m.items.filter((l) => l.qty > 0);
      if (!given.length) throw new UserError("Nothing was handed over. Cancel the order instead.");

      for (const l of m.counts) this.count(d.shopId, l.productId, l.qty, at, "visit");
      const agreed = new Map(d.items.map((l) => [l.productId, l.pricePaise]));
      this.db.run("DELETE FROM delivery_items WHERE delivery_id = ?", id);
      for (const l of given) {
        this.db.run("INSERT INTO delivery_items VALUES (?, ?, ?, ?)", id, l.productId, l.qty, agreed.get(l.productId) ?? this.product(l.productId).pricePaise);
        this.db.run("INSERT INTO stock_moves (product_id, qty, reason, delivery_id, at) VALUES (?, ?, 'delivered', ?, ?)", l.productId, -l.qty, id, at);
      }
      this.db.run(
        "UPDATE deliveries SET status = 'delivered', delivered_at = ?, note = ?, request_id = ? WHERE id = ?", at, m.note, m.requestId, id,
      );
      if (m.paidPaise > 0) {
        this.db.run("INSERT INTO payments (shop_id, delivery_id, amount_paise, method, at) VALUES (?, ?, ?, ?, ?)", d.shopId, id, m.paidPaise, m.method, at);
      }
      return { repeated: false };
    });
  }

  addPayment(raw: z.input<typeof input.paymentInput>): { repeated: boolean } {
    const p = input.paymentInput.parse(raw);
    return this.db.tx(() => {
      this.shop(p.shopId);
      if (this.db.get("SELECT 1 AS x FROM payments WHERE request_id = ?", p.requestId)) return { repeated: true };
      this.db.run(
        "INSERT INTO payments (shop_id, amount_paise, method, at, request_id) VALUES (?, ?, ?, ?, ?)", p.shopId, p.amountPaise, p.method, this.stamp(), p.requestId,
      );
      return { repeated: false };
    });
  }

  // ---- the day's round -------------------------------------------------------------------

  /** Open deliveries due by `day`, in driving order. Late ones are included so none get lost. */
  round(day = this.today()) {
    const settings = this.settings();
    const stops = this.deliveries("status = 'planned' AND due_on <= ? ORDER BY position IS NULL, position, id", day)
      .map((d) => ({ ...d, shop: this.shop(d.shopId) }));
    const located = stops.filter((s) => s.shop.lat !== null);
    const load = this.products().map((product) => ({
      product, qty: stops.reduce((t, s) => t + (s.items.find((i) => i.productId === product.id)?.qty ?? 0), 0),
    }));
    const depot = { lat: settings.depotLat, lng: settings.depotLng };
    return {
      day, stops, load,
      planned: stops.length > 0 && located.every((s) => s.position !== null),
      km: routeKm(depot, located.map((s) => ({ lat: s.shop.lat!, lng: s.shop.lng! }))),
      done: this.deliveries("status = 'delivered' ORDER BY delivered_at DESC LIMIT 200").filter((d) => dayOf(d.deliveredAt!) === day),
    };
  }

  /** Puts the round in the shortest order, from the depot or from where the van is now. */
  optimiseRound(from?: { lat: number; lng: number }) {
    return this.db.tx(() => {
      const { stops } = this.round();
      const s = this.settings();
      const plan = planRoute(
        from ?? { lat: s.depotLat, lng: s.depotLng },
        stops.filter((x) => x.shop.lat !== null).map((x) => ({ id: x.id, lat: x.shop.lat!, lng: x.shop.lng! })),
      );
      const unplaced = stops.filter((x) => x.shop.lat === null).map((x) => x.id);
      [...plan.order, ...unplaced].forEach((id, i) => this.db.run("UPDATE deliveries SET position = ? WHERE id = ?", i + 1, id));
      return { ...plan, unplaced: unplaced.length };
    });
  }

  // ---- history ---------------------------------------------------------------------------

  history(shopId: number, limit = 30) {
    const names = new Map(this.products().map((p) => [p.id, p.name]));
    const say = (items: { productId: number; qty: number }[]) =>
      items.filter((i) => i.qty > 0).map((i) => `${i.qty} ${names.get(i.productId)}`).join(", ");
    const rows: { at: string; kind: "call" | "delivery" | "payment" | "count"; text: string; note: string }[] = [];
    for (const c of this.db.all<{ at: string; outcome: string; note: string }>("SELECT at, outcome, note FROM calls WHERE shop_id = ? ORDER BY at DESC LIMIT ?", shopId, limit)) {
      rows.push({ at: c.at, kind: "call", text: c.outcome === "answered" ? "Spoke on the phone" : "Called, no answer", note: c.note });
    }
    for (const d of this.deliveries("shop_id = ? AND status = 'delivered' ORDER BY delivered_at DESC LIMIT ?", shopId, limit)) {
      rows.push({ at: d.deliveredAt!, kind: "delivery", text: `Delivered ${say(d.items)}`, note: d.note });
    }
    for (const p of this.db.all<{ at: string; amount: number; method: string }>("SELECT at, amount_paise AS amount, method FROM payments WHERE shop_id = ? ORDER BY at DESC LIMIT ?", shopId, limit)) {
      rows.push({ at: p.at, kind: "payment", text: `Paid ${rupees(p.amount)} by ${p.method === "upi" ? "UPI" : "cash"}`, note: "" });
    }
    const counts = new Map<string, { productId: number; qty: number }[]>();
    for (const c of this.db.all<{ at: string; productId: number; qty: number }>("SELECT at, product_id AS productId, qty FROM stock_counts WHERE shop_id = ? ORDER BY at DESC LIMIT ?", shopId, limit * 2)) {
      counts.set(c.at, [...(counts.get(c.at) ?? []), c]);
    }
    for (const [at, items] of counts) rows.push({ at, kind: "count", text: `On the shelf: ${items.map((i) => `${i.qty} ${names.get(i.productId)}`).join(", ")}`, note: "" });
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }

  /** Sales value handed over and money collected since a day. */
  totals(sinceDay: string) {
    const since = new Date(`${sinceDay}T00:00:00+05:30`).toISOString();
    const one = (sql: string) => this.db.get<{ v: number | null }>(sql, since)?.v ?? 0;
    return {
      soldPaise: one("SELECT SUM(i.qty * i.price_paise) AS v FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id WHERE d.status = 'delivered' AND d.delivered_at >= ?"),
      collectedPaise: one("SELECT SUM(amount_paise) AS v FROM payments WHERE at >= ?"),
      deliveries: one("SELECT COUNT(*) AS v FROM deliveries WHERE status = 'delivered' AND delivered_at >= ?"),
    };
  }
}

type CallInputRaw = z.input<typeof input.callInput>;

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);

function levelOf(forecasts: ProductForecast[], today: string): Level {
  if (forecasts.every((f) => f.runsOutOn === null && f.lastCountAt === null)) return "unknown";
  if (forecasts.some((f) => f.emptyNow >= 0.5)) return "out";
  if (forecasts.some((f) => f.callBy !== null && f.callBy <= today)) return "soon";
  return "ok";
}

export function relativeDay(day: string, today: string): string {
  const d = dayDiff(today, day);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

export function rupees(paise: number): string {
  const whole = paise % 100 === 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  }).format(paise / 100);
}
