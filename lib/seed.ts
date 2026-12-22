import type { Db } from "./db";
import { mulberry32, poisson } from "./random";
import { Store } from "./store";
import { addDays, dayOf, instantOf } from "./time";

// Invented shops. The phone numbers start with 00000, which no real Indian number does.
const SHOPS: [name: string, owner: string, area: string, lat: number, lng: number, language: "en" | "hi", speed: number][] = [
  ["Shree Ganesh Kirana", "Ramesh", "Kothrud", 18.5089, 73.8143, "hi", 3.4],
  ["New Bharat Stores", "Imran", "Karve Nagar", 18.4912, 73.8198, "hi", 1.6],
  ["Annapurna General Store", "Sunita", "Warje", 18.4826, 73.7989, "en", 2.3],
  ["Patil Provision", "Vikas", "Erandwane", 18.5096, 73.8344, "en", 4.6],
  ["Lucky Tea & Snacks", "Salim", "Deccan", 18.5167, 73.8411, "hi", 5.8],
  ["Mahalaxmi Super Shop", "Deepa", "Shivajinagar", 18.5308, 73.8475, "en", 2.9],
  ["School Corner", "Joseph", "Aundh", 18.5602, 73.8101, "en", 6.4],
  ["Om Sai Traders", "Ganesh", "Baner", 18.5594, 73.7868, "hi", 1.9],
  ["Royal Medical & General", "Farah", "Pashan", 18.5402, 73.7934, "en", 1.1],
  ["Jai Hind Kirana", "Suresh", "Sadashiv Peth", 18.5085, 73.8508, "hi", 3.1],
  ["City Bakery", "Anita", "Camp", 18.5148, 73.8786, "en", 4.0],
  ["Station Point Stall", "Raju", "Pune Station", 18.5286, 73.8742, "hi", 7.2],
  ["Vaishnavi Stores", "Meena", "Swargate", 18.5018, 73.8636, "hi", 2.6],
  ["Green Leaf Mart", "Kiran", "Bibwewadi", 18.4783, 73.8651, "en", 1.4],
];

/** Lives through sixty days of business using the real rules, so the demo data is always consistent. */
export function seedDemo(db: Db, end = new Date()) {
  let clock = end;
  const store = new Store(db, () => clock);
  const r = mulberry32(7);
  const today = dayOf(end);
  const first = addDays(today, -60);

  db.tx(() => {
    clock = instantOf(first, "09:00");
    store.saveSettings({ ...store.settings(), businessName: "Demo Candy Supply" });
    store.moveStock({ productId: 1, mode: "received", qty: 3200 });
    store.moveStock({ productId: 2, mode: "received", qty: 2900 });
    const shops = SHOPS.map(([name, owner, area, lat, lng, language, speed], i) => ({
      id: store.addShop({ name, owner, area, lat, lng, language, address: `${area}, Pune`, phone: `+91 00000 000${String(i + 10)}` }),
      speed: [speed, speed * (0.5 + r() * 0.8)] as const,
      shelf: [20, 20],
      nextCall: addDays(first, 1 + Math.floor(r() * 5)),
      open: null as { id: number; day: string; items: { productId: number; qty: number }[] } | null,
    }));
    let request = 0;

    for (let day = first; day < today; day = addDays(day, 1)) {
      shops.forEach((s, i) => {
        const counts = () => s.shelf.map((qty, p) => ({ productId: p + 1, qty }));
        if (s.open?.day === day) {
          clock = instantOf(day, `1${1 + (i % 6)}:${10 + i}`);
          const value = s.open.items.reduce((t, l) => t + l.qty * (l.productId === 1 ? 4000 : 5000), 0);
          const pays = r() < 0.72 ? value : r() < 0.5 ? Math.round(value / 200_00) * 100_00 : 0;
          store.markDelivered(s.open.id, {
            requestId: `demo-delivery-${request++}`, items: s.open.items, counts: counts(), paidPaise: pays, method: r() < 0.55 ? "upi" : "cash",
          });
          for (const l of s.open.items) s.shelf[l.productId - 1]! += l.qty;
          s.open = null;
          s.nextCall = addDays(day, 8 + Math.floor(r() * 6));
        } else if (s.nextCall === day && !s.open) {
          clock = instantOf(day, `10:${10 + i}`);
          if (r() < 0.15) {
            store.logCall({ shopId: s.id, outcome: "no_answer" });
            s.nextCall = addDays(day, 1);
          } else {
            const items = s.speed.map((v, p) => ({
              productId: p + 1, qty: s.shelf[p]! < v * 6 ? Math.max(5, Math.round((v * 13) / 5) * 5) : 0,
            })).filter((l) => l.qty > 0);
            const dueOn = addDays(day, 1);
            const { deliveryId } = store.logCall({ shopId: s.id, outcome: "answered", counts: counts(), order: items, deliverOn: dueOn });
            if (deliveryId && dueOn < today) s.open = { id: deliveryId, day: dueOn, items };
            if (!deliveryId) s.nextCall = addDays(day, 4);
          }
        }
        s.speed.forEach((v, p) => { s.shelf[p] = Math.max(0, s.shelf[p]! - poisson(v, r)); });
      });
    }

    // A useful "today": a few drops to make and one promised call-back.
    clock = end;
    const wanting = shops.filter((s) => !store.openDelivery(s.id));
    for (const s of wanting.slice(0, 4)) {
      store.addOrder({ shopId: s.id, dueOn: today, items: s.speed.map((v, p) => ({ productId: p + 1, qty: Math.max(5, Math.round((v * 12) / 5) * 5) })) });
    }
    const cb = wanting[4];
    if (cb) store.setCallback({ shopId: cb.id, dueAt: new Date(end.getTime() + 3_600_000).toISOString(), reason: "Owner was busy, asked for a call later" });
  });
}
