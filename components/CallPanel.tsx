"use client";
import { useEffect, useRef, useState } from "react";
import { act, useAct } from "@/lib/act";
import type { ShopView } from "@/lib/store";
import { addDays, dayOf, niceDay } from "@/lib/time";
import { Panel, Qty } from "./Panel";
import { Candy, Icon } from "./ui";

type Amounts = Record<number, number | null>;
interface Speech { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null }

const toLines = (a: Amounts, keepZero: boolean) =>
  Object.entries(a).filter(([, q]) => q !== null && (keepZero || q > 0)).map(([id, qty]) => ({ productId: Number(id), qty: qty! }));
/** datetime-local value for an instant, in Indian time. */
const localValue = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 16);

export function CallPanel({ shop, leadDays, onClose }: { shop: ShopView; leadDays: number; onClose: () => void }) {
  const today = dayOf(new Date());
  const [answered, setAnswered] = useState(true);
  const [note, setNote] = useState("");
  const [counts, setCounts] = useState<Amounts>(() => Object.fromEntries(shop.forecasts.map((f) => [f.product.id, null])));
  const [order, setOrder] = useState<Amounts>(() => Object.fromEntries(shop.forecasts.map((f) => [f.product.id, shop.open?.items.find((i) => i.productId === f.product.id)?.qty ?? 0])));
  const [deliverOn, setDeliverOn] = useState(shop.open?.dueOn && shop.open.dueOn >= today ? shop.open.dueOn : addDays(today, leadDays));
  const [callback, setCallback] = useState("");
  const [message, setMessage] = useState("");
  const reading = useAct();
  const saving = useAct();
  const speech = useSpeech((heard) => setNote((n) => `${n} ${heard}`.trim()));
  const ordering = toLines(order, false).length > 0;

  async function fill() {
    setMessage("");
    const out = await reading.run(() => act("readNote", { note }));
    if (!out) return;
    const r = out.reading;
    setAnswered(r.outcome === "answered");
    if (r.counts.length) setCounts((c) => ({ ...c, ...Object.fromEntries(r.counts.map((l) => [l.productId, l.qty])) }));
    if (r.order.length) setOrder((o) => ({ ...o, ...Object.fromEntries(r.order.map((l) => [l.productId, l.qty])) }));
    if (r.deliverOn) setDeliverOn(r.deliverOn);
    if (r.callbackAt) setCallback(localValue(r.callbackAt));
    setMessage([out.warning, r.unclear || "Filled in. Check the numbers, then save."].filter(Boolean).join(" "));
  }

  async function save() {
    const ok = await saving.run(() => act("logCall", {
      shopId: shop.id, outcome: answered ? "answered" : "no_answer", note,
      counts: answered ? toLines(counts, true) : [], order: answered ? toLines(order, false) : [],
      deliverOn: answered && ordering ? deliverOn : null,
      callbackAt: callback ? new Date(`${callback}:00+05:30`).toISOString() : null,
    }));
    if (ok) onClose();
  }

  return (
    <Panel title={shop.name} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="actions" role="group" aria-label="Did they answer?">
          <button type="button" className="btn" aria-pressed={answered} onClick={() => setAnswered(true)}>Answered</button>
          <button type="button" className="btn" aria-pressed={!answered} onClick={() => setAnswered(false)}>No answer</button>
        </div>

        <div className="field">
          <label htmlFor="note">What did they say?</label>
          <textarea id="note" className="input" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
            placeholder="Ginger finished, peanut 4 left. Send 20 each on Friday." />
          <div className="wrap">
            {speech.available && (
              <button type="button" className="btn" aria-pressed={speech.on} onClick={speech.toggle}><Icon name="mic" size={20} />{speech.on ? "Listening. Tap to stop" : "Speak"}</button>
            )}
            <button type="button" className="btn" disabled={!note.trim() || reading.pending} onClick={() => void fill()}>{reading.pending ? "Reading…" : "Fill in the form"}</button>
          </div>
          {speech.error && <p className="note warn">{speech.error}</p>}
          {message && <p className="note" role="status">{message}</p>}
          {reading.error && <p className="note bad" role="alert">{reading.error}</p>}
        </div>

        {answered && (
          <>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="legend">Packets left on their shelf</legend>
              {shop.forecasts.map((f) => (
                <div className="qty" key={f.product.id}>
                  <span>{f.product.name}<br /><span className="muted small">{f.lastCountAt ? `Expected about ${Math.round(f.stockNow)}` : "Never counted"}</span></span>
                  <Qty blank label={`${f.product.name} left`} value={counts[f.product.id] ?? null} onChange={(v) => setCounts((c) => ({ ...c, [f.product.id]: v }))} />
                </div>
              ))}
            </fieldset>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="legend">{shop.open ? "Open order (saving replaces it)" : "Order to deliver"}</legend>
              {shop.forecasts.map((f) => (
                <div className="qty" key={f.product.id}>
                  <span>
                    <Candy product={f.product} qty={order[f.product.id] ?? 0} />
                    {f.orderNow && !order[f.product.id] && f.suggestedQty > 0 && (
                      <><br /><button type="button" className="btn plain small" onClick={() => setOrder((o) => ({ ...o, [f.product.id]: f.suggestedQty }))}>Use suggested {f.suggestedQty}</button></>
                    )}
                  </span>
                  <Qty label={`${f.product.name} to deliver`} step={f.product.packSize} value={order[f.product.id] ?? 0} onChange={(v) => setOrder((o) => ({ ...o, [f.product.id]: v }))} />
                </div>
              ))}
              {ordering && (
                <div className="field">
                  <label htmlFor="due">Deliver on</label>
                  <input id="due" type="date" className="input" required min={today} value={deliverOn} onChange={(e) => setDeliverOn(e.target.value)} />
                  {deliverOn && <p className="muted small">{niceDay(deliverOn)}</p>}
                </div>
              )}
            </fieldset>
          </>
        )}

        <div className="field">
          <label htmlFor="cb">Call them back at (optional)</label>
          <input id="cb" type="datetime-local" className="input" value={callback} onChange={(e) => setCallback(e.target.value)} />
          <div className="wrap">
            {([["In 2 hours", () => localValue(new Date(Date.now() + 7_200_000).toISOString())], ["Tomorrow 10 am", () => `${addDays(today, 1)}T10:00`], ["In 3 days", () => `${addDays(today, 3)}T10:00`]] as const).map(([label, value]) => (
              <button type="button" key={label} className="btn small" onClick={() => setCallback(value())}>{label}</button>
            ))}
            {callback && <button type="button" className="btn plain small" onClick={() => setCallback("")}>Clear</button>}
          </div>
        </div>

        <div className="foot">
          {saving.error && <p className="note bad" role="alert">{saving.error}</p>}
          <button className="btn main wide" disabled={saving.pending}>{saving.pending ? "Saving…" : ordering && answered ? "Save call and order" : "Save call"}</button>
        </div>
      </form>
    </Panel>
  );
}

/** The browser's own speech recognition. Chrome sends the audio to Google to turn it into text. */
function useSpeech(onText: (text: string) => void) {
  const [on, setOn] = useState(false);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<Speech | null>(null);
  useEffect(() => {
    setAvailable(window.isSecureContext && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window));
    return () => ref.current?.stop();
  }, []);
  function toggle() {
    if (on) return ref.current?.stop();
    const w = window as unknown as Record<string, new () => Speech>;
    const s = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)!();
    s.lang = "en-IN";
    s.continuous = true;
    s.interimResults = false;
    s.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(String(e.results[i][0].transcript).trim());
    };
    s.onerror = (e) => setError(e.error === "not-allowed" ? "The microphone is blocked. Allow it in the browser, or type." : "Could not hear that. Try again, or type.");
    s.onend = () => setOn(false);
    ref.current = s;
    setError("");
    s.start();
    setOn(true);
  }
  return { on, available, error, toggle };
}
