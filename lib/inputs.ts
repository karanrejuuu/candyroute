import { z } from "zod";
import { isDay } from "./time";

export const id = z.number().int().positive();
const qty = z.number().int().min(0).max(100_000);
export const day = z.string().refine(isDay, "Use a real date");
const phone = z
  .string()
  .trim()
  .max(20)
  .refine((s) => s === "" || /^\+?[\d\s-]{7,20}$/.test(s), "That phone number does not look right");
const requestId = z.string().min(8).max(100);
export const lines = z
  .array(z.object({ productId: id, qty }))
  .max(20)
  .refine((l) => new Set(l.map((x) => x.productId)).size === l.length, "Each product can appear once");

export const shopInput = z
  .object({
    name: z.string().trim().min(1, "Give the shop a name").max(120),
    owner: z.string().trim().max(120).default(""),
    phone: phone.default(""),
    area: z.string().trim().max(120).default(""),
    address: z.string().trim().max(300).default(""),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lng: z.number().min(-180).max(180).nullable().default(null),
    language: z.enum(["en", "hi"]).default("en"),
    notes: z.string().trim().max(1000).default(""),
  })
  .refine((s) => (s.lat === null) === (s.lng === null), "A map position needs both numbers");
export type ShopInput = z.infer<typeof shopInput>;

export const callInput = z.object({
  shopId: id,
  outcome: z.enum(["answered", "no_answer"]),
  note: z.string().trim().max(1000).default(""),
  counts: lines.default([]),
  order: lines.default([]),
  deliverOn: day.nullable().default(null),
  callbackAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type CallInput = z.input<typeof callInput>;

export const orderInput = z.object({ shopId: id, dueOn: day, items: lines });
export const callbackInput = z.object({
  shopId: id,
  dueAt: z.iso.datetime({ offset: true }),
  reason: z.string().trim().max(300).default(""),
});

export const deliveredInput = z.object({
  requestId,
  items: lines,
  /** What was on the shelf before restocking. */
  counts: lines.default([]),
  paidPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  method: z.enum(["cash", "upi"]).default("cash"),
  note: z.string().trim().max(1000).default(""),
  /** When it happened. The phone may have been offline, so this can be earlier than now. */
  at: z.iso.datetime({ offset: true }).optional(),
});
export type DeliveredInput = z.input<typeof deliveredInput>;

export const paymentInput = z.object({
  requestId,
  shopId: id,
  amountPaise: z.number().int().positive().max(1_000_000_000),
  method: z.enum(["cash", "upi"]),
});

export const stockInput = z.object({
  productId: id,
  mode: z.enum(["received", "recount"]),
  qty,
});

export const productInput = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  pricePaise: z.number().int().min(0).max(10_000_000),
  packSize: z.number().int().min(1).max(1000),
});

export const settingsInput = z.object({
  businessName: z.string().trim().min(1).max(80),
  depotLat: z.number().min(-90).max(90),
  depotLng: z.number().min(-180).max(180),
  leadDays: z.number().int().min(0).max(14),
  coverDays: z.number().int().min(3).max(60),
  riskTolerance: z.number().min(0.01).max(0.5),
});
