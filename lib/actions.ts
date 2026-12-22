import { z } from "zod";
import { decide } from "./ai/assistant";
import { aiErrorMessage, aiReady, anthropic } from "./ai/client";
import { readNoteAI, readNoteBasic, type NoteReading } from "./ai/notes";
import * as input from "./inputs";
import type { Store } from "./store";

const byId = z.object({ id: input.id });

/** Every change the screens can make, in one typed list. The client's `act()` takes its types from here. */
export const actions = {
  saveShop: (s: Store, raw: { id: number | null; shop: z.input<typeof input.shopInput> }) => {
    const id = input.id.nullable().parse(raw.id);
    if (id === null) return { id: s.addShop(raw.shop) };
    s.updateShop(id, raw.shop);
    return { id };
  },
  setShopActive: (s: Store, raw: { id: number; active: boolean }) => {
    const p = byId.extend({ active: z.boolean() }).parse(raw);
    s.setShopActive(p.id, p.active);
    return {};
  },
  importShops: (s: Store, raw: { rows: unknown[] }) => s.importShops(z.array(z.unknown()).min(1, "No rows found").max(2000).parse(raw.rows)),
  readNote: async (s: Store, raw: { note: string }): Promise<{ reading: NoteReading; by: "ai" | "basic"; warning: string }> => {
    const note = z.string().trim().min(1, "Type or say something first").max(1000).parse(raw.note);
    if (!aiReady()) return { reading: readNoteBasic(note, s.now()), by: "basic", warning: "" };
    try {
      return { reading: await readNoteAI(anthropic(), note, s.products(), s.now()), by: "ai", warning: "" };
    } catch (e) {
      console.error("AI note reading failed:", e instanceof Error ? e.message : e);
      return { reading: readNoteBasic(note, s.now()), by: "basic", warning: `${aiErrorMessage(e)} Used the simple reader instead.` };
    }
  },
  logCall: (s: Store, raw: input.CallInput) => s.logCall(raw),
  addOrder: (s: Store, raw: z.input<typeof input.orderInput>) => ({ id: s.addOrder(raw) }),
  cancelDelivery: (s: Store, raw: { id: number }) => {
    s.cancelDelivery(byId.parse(raw).id);
    return {};
  },
  markDelivered: (s: Store, raw: { id: number; delivery: input.DeliveredInput }) => s.markDelivered(byId.parse({ id: raw.id }).id, raw.delivery),
  addPayment: (s: Store, raw: z.input<typeof input.paymentInput>) => s.addPayment(raw),
  optimiseRound: (s: Store, raw: { from?: { lat: number; lng: number } }) =>
    s.optimiseRound(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional().parse(raw.from)),
  moveStock: (s: Store, raw: z.input<typeof input.stockInput>) => {
    s.moveStock(raw);
    return {};
  },
  updateProduct: (s: Store, raw: z.input<typeof input.productInput>) => {
    s.updateProduct(raw);
    return {};
  },
  saveSettings: (s: Store, raw: z.input<typeof input.settingsInput>) => {
    s.saveSettings(raw);
    return {};
  },
  decideProposal: (s: Store, raw: { id: number; approve: boolean }) => {
    const p = byId.extend({ approve: z.boolean() }).parse(raw);
    decide(s, p.id, p.approve);
    return {};
  },
};
export type Actions = typeof actions;
export type ActionName = keyof Actions;
