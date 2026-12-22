"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { act, newRequestId, useAct } from "@/lib/act";
import { deliver } from "@/lib/outbox";
import { rupees } from "@/lib/money";
import type { Delivery, ShopView } from "@/lib/store";
import { useOutbox } from "./Outbox";
import { Panel, Qty } from "./Panel";
import { Candy } from "./ui";

export function DeliverButton({ delivery, shop }: { delivery: Delivery; shop: ShopView }) {
  const [open, setOpen] = useState(false);
  const waiting = useOutbox().some((w) => w.input.id === delivery.id);
  if (waiting) return <p className="note warn">Marked delivered. Waiting for signal to send.</p>;
  return (
    <>
      <button className="btn main" onClick={() => setOpen(true)}>Mark delivered</button>
      {open && <DeliverPanel delivery={delivery} shop={shop} onClose={() => setOpen(false)} />}
    </>
  );
}

function DeliverPanel({ delivery, shop, onClose }: { delivery: Delivery; shop: ShopView; onClose: () => void }) {
  const router = useRouter();
  const { run, pending, error } = useAct();
  // One id for the life of this form, so a second tap or a resend cannot count twice.
  const [requestId] = useState(newRequestId);
  const [given, setGiven] = useState<Record<number, number>>(() => Object.fromEntries(shop.forecasts.map((f) => [f.product.id, delivery.items.find((i) => i.productId === f.product.id)?.qty ?? 0])));
  const [counts, setCounts] = useState<Record<number, number | null>>({});
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  const [note, setNote] = useState("");
  const price = (id: number) => delivery.items.find((i) => i.productId === id)?.pricePaise ?? shop.forecasts.find((f) => f.product.id === id)!.product.pricePaise;
  const total = Object.entries(given).reduce((t, [id, q]) => t + q * price(Number(id)), 0);
  const paidPaise = Math.round(Number(paid || 0) * 100);
  const after = shop.balancePaise + total - paidPaise;

  async function save() {
    const sent = await run(() => deliver({
      label: shop.name,
      input: {
        id: delivery.id,
        delivery: {
          requestId, at: new Date().toISOString(), note, method, paidPaise,
          items: Object.entries(given).filter(([, q]) => q > 0).map(([id, qty]) => ({ productId: Number(id), qty })),
          counts: Object.entries(counts).filter(([, q]) => q !== null).map(([id, qty]) => ({ productId: Number(id), qty: qty! })),
        },
      },
    }));
    if (sent !== undefined) onClose();
  }
  async function cancel() {
    if (!confirm(`Cancel the order for ${shop.name}?`)) return;
    if (await run(() => act("cancelDelivery", { id: delivery.id }))) {
      onClose();
      router.refresh();
    }
  }

  return (
    <Panel title={`Deliver to ${shop.name}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="legend">Left on the shelf before you restock</legend>
          <p className="muted small">A quick count makes the next reminder more accurate. Leave blank if you did not look.</p>
          {shop.forecasts.map((f) => (
            <div className="qty" key={f.product.id}>
              <span>{f.product.name}</span>
              <Qty blank label={`${f.product.name} on shelf`} value={counts[f.product.id] ?? null} onChange={(v) => setCounts((c) => ({ ...c, [f.product.id]: v }))} />
            </div>
          ))}
        </fieldset>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="legend">Packets handed over</legend>
          {shop.forecasts.map((f) => (
            <div className="qty" key={f.product.id}>
              <Candy product={f.product} qty={given[f.product.id] ?? 0} />
              <Qty label={`${f.product.name} handed over`} value={given[f.product.id] ?? 0} onChange={(v) => setGiven((g) => ({ ...g, [f.product.id]: v ?? 0 }))} />
            </div>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="paid">Money received (₹)</label>
          <input id="paid" className="input num" inputMode="decimal" placeholder="0" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d.]/g, "").replace(/(\..{0,2}).*/, "$1"))} />
          <div className="wrap">
            <button type="button" className="btn small" onClick={() => setPaid(String(total / 100))}>This delivery {rupees(total)}</button>
            {shop.balancePaise > 0 && <button type="button" className="btn small" onClick={() => setPaid(String((total + shop.balancePaise) / 100))}>Everything {rupees(total + shop.balancePaise)}</button>}
          </div>
          <div className="actions" role="group" aria-label="Paid by">
            <button type="button" className="btn" aria-pressed={method === "cash"} onClick={() => setMethod("cash")}>Cash</button>
            <button type="button" className="btn" aria-pressed={method === "upi"} onClick={() => setMethod("upi")}>UPI</button>
          </div>
          <p className="muted">After this, {after > 0 ? `they owe ${rupees(after)}` : after < 0 ? `they have paid ${rupees(-after)} extra` : "nothing is owed"}.</p>
        </div>
        <div className="field">
          <label htmlFor="dnote">Note (optional)</label>
          <input id="dnote" className="input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="foot">
          {error && <p className="note bad" role="alert">{error}</p>}
          <button className="btn main wide" disabled={pending || total === 0 && !Object.values(given).some(Boolean)}>{pending ? "Saving…" : "Save as delivered"}</button>
          <button type="button" className="btn plain danger" disabled={pending} onClick={() => void cancel()}>Cancel this order</button>
        </div>
      </form>
    </Panel>
  );
}
