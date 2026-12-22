"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { act, newRequestId, post, useAct } from "@/lib/act";
import { shopsFromCsv } from "@/lib/csv";
import { rupees } from "@/lib/money";
import type { Product, Settings } from "@/lib/store";
import { LocationField } from "./LocationField";
import { Panel, Qty } from "./Panel";

export function LoginForm({ first }: { first: boolean }) {
  const router = useRouter();
  const { run, pending, error } = useAct();
  const [pin, setPin] = useState("");
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const out = await run(() => post("/api/login", { pin }) as Promise<{ next: string }>);
      if (out) router.push(out.next);
    }}>
      <div className="field">
        <label htmlFor="pin">{first ? "Choose a PIN (6 to 12 digits)" : "PIN"}</label>
        <input id="pin" className="input" type="password" inputMode="numeric" autoComplete={first ? "new-password" : "current-password"} autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      <button className="btn main wide" disabled={pending || !pin}>{first ? "Start" : "Open"}</button>
    </form>
  );
}

export function LogoutButton() {
  const { run } = useAct();
  return <button className="btn" onClick={async () => { 
    if (!(await run(() => post("/api/logout", {})))) return;
    // Saved pages hold phone numbers and balances, so they go too.
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    location.href = "/login";
   }}>Sign out</button>;
}

export function OptimiseButton({ planned }: { planned: boolean }) {
  const { run, pending, error } = useAct();
  const [note, setNote] = useState("");
  const from = () => new Promise<{ lat: number; lng: number }>((ok, no) =>
    navigator.geolocation.getCurrentPosition((g) => ok({ lat: g.coords.latitude, lng: g.coords.longitude }), () => no(new Error("Could not get your location. Allow it, or use the other button.")), { timeout: 15_000 }));
  const go = async (here: boolean) => {
    const out = await run(async () => act("optimiseRound", here ? { from: await from() } : {}));
    setNote(out ? `Best order set.${out.unplaced ? ` ${out.unplaced} without a map position ${out.unplaced === 1 ? "is" : "are"} at the end.` : ""}` : "");
  };
  return (
    <div className="section">
      <div className="actions">
        <button className={`btn ${planned ? "" : "main"}`} disabled={pending} onClick={() => void go(false)}>{pending ? "Working…" : planned ? "Plan again" : "Find the shortest order"}</button>
        {planned && <button className="btn" disabled={pending} onClick={() => void go(true)}>From where I am</button>}
      </div>
      {note && <p className="note" role="status">{note}</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
    </div>
  );
}

export function PaymentButton({ shopId, balancePaise }: { shopId: number; balancePaise: number }) {
  const [open, setOpen] = useState(false);
  return <><button className="btn" onClick={() => setOpen(true)}>Record payment</button>{open && <PaymentPanel shopId={shopId} balancePaise={balancePaise} onClose={() => setOpen(false)} />}</>;
}
function PaymentPanel({ shopId, balancePaise, onClose }: { shopId: number; balancePaise: number; onClose: () => void }) {
  const { run, pending, error } = useAct();
  const [requestId] = useState(newRequestId);
  const [amount, setAmount] = useState(balancePaise > 0 ? String(balancePaise / 100) : "");
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  return (
    <Panel title="Record payment" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => act("addPayment", { requestId, shopId, amountPaise: Math.round(Number(amount) * 100), method }))) onClose();
      }}>
        <div className="field">
          <label htmlFor="amt">Amount (₹)</label>
          <input id="amt" className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").replace(/(\..{0,2}).*/, "$1"))} />
          {balancePaise > 0 && <p className="muted">They owe {rupees(balancePaise)}.</p>}
        </div>
        <div className="actions">
          <button type="button" className="btn" aria-pressed={method === "cash"} onClick={() => setMethod("cash")}>Cash</button>
          <button type="button" className="btn" aria-pressed={method === "upi"} onClick={() => setMethod("upi")}>UPI</button>
        </div>
        {error && <p className="note bad" role="alert">{error}</p>}
        <button className="btn main wide" disabled={pending || !(Number(amount) > 0)}>Save payment</button>
      </form>
    </Panel>
  );
}

export function HideShopButton({ id, active }: { id: number; active: boolean }) {
  const { run, pending, error } = useAct();
  return (
    <div className="section">
      <div><button className={`btn ${active ? "danger" : ""}`} disabled={pending} onClick={() => void run(() => act("setShopActive", { id, active: !active }))}>{active ? "Hide this shop" : "Bring this shop back"}</button></div>
      {active && <p className="muted small">Hides it from calls and the map. Its history and money owed are kept.</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
    </div>
  );
}

export function StockForm({ rows }: { rows: { product: Product; onHand: number; promised: number }[] }) {
  return <ul className="sheet">{rows.map((r) => <li key={r.product.id}><StockRow {...r} /></li>)}</ul>;
}
function StockRow({ product, onHand, promised }: { product: Product; onHand: number; promised: number }) {
  const { run, pending, error } = useAct();
  const [qty, setQty] = useState(0);
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(String(product.pricePaise / 100));
  const [pack, setPack] = useState(String(product.packSize));
  const move = async (mode: "received" | "recount") => {
    if (mode === "recount" && !confirm(`Set ${product.name} in the warehouse to exactly ${qty}?`)) return;
    if (await run(() => act("moveStock", { productId: product.id, mode, qty }))) setQty(0);
  };
  return (
    <div className="row">
      <div className="line"><h3>{product.name}</h3><span className="num">{onHand} in hand, {promised} promised</span></div>
      <Qty label={`${product.name} packets`} value={qty} step={product.packSize} onChange={(v) => setQty(v ?? 0)} />
      <div className="wrap">
        <button className="btn main" disabled={pending || qty === 0} onClick={() => void move("received")}>Add new stock</button>
        <button className="btn" disabled={pending} onClick={() => void move("recount")}>I counted: set to this</button>
      </div>
      <details>
        <summary>Name, price and pack size</summary>
        <form className="form" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void run(() => act("updateProduct", { id: product.id, name, pricePaise: Math.round(Number(price) * 100), packSize: Number(pack) })); }}>
          <div className="field"><label htmlFor={`n${product.id}`}>Name</label><input id={`n${product.id}`} className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="two">
            <div className="field"><label htmlFor={`p${product.id}`}>Price per packet (₹)</label><input id={`p${product.id}`} className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            <div className="field"><label htmlFor={`k${product.id}`}>Order in steps of</label><input id={`k${product.id}`} className="input" inputMode="numeric" value={pack} onChange={(e) => setPack(e.target.value)} /></div>
          </div>
          <button className="btn" disabled={pending}>Save product</button>
          <p className="muted small">A new price applies to new orders only.</p>
        </form>
      </details>
      {error && <p className="note bad" role="alert">{error}</p>}
    </div>
  );
}

export function SettingsForm({ settings, first }: { settings: Settings; first: boolean }) {
  const router = useRouter();
  const { run, pending, error } = useAct();
  const [s, setS] = useState(settings);
  const [saved, setSaved] = useState(false);
  const centre = useMemo(() => ({ lat: settings.depotLat, lng: settings.depotLng }), [settings.depotLat, settings.depotLng]);
  const at = useMemo(() => ({ lat: s.depotLat, lng: s.depotLng }), [s.depotLat, s.depotLng]);
  const num = (key: "leadDays" | "coverDays", label: string, max: number, min = 0) => (
    <div className="field"><label htmlFor={key}>{label}</label><input id={key} type="number" min={min} max={max} className="input" value={s[key]} onChange={(e) => setS({ ...s, [key]: Number(e.target.value) })} /></div>
  );
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      setSaved(false);
      if (await run(() => act("saveSettings", s))) { if (first) router.push("/shops/import"); else setSaved(true); }
    }}>
      <div className="field"><label htmlFor="biz">Business name</label><input id="biz" className="input" required value={s.businessName} onChange={(e) => setS({ ...s, businessName: e.target.value })} /><p className="muted small">Used in WhatsApp messages.</p></div>
      <LocationField required label="Where the van starts" value={at} centre={centre} onChange={(p) => p && setS({ ...s, depotLat: p.lat, depotLng: p.lng })} />
      <div className="two">{num("leadDays", "Days from order to delivery", 14)}{num("coverDays", "Days a delivery should last", 60, 3)}</div>
      <div className="field">
        <label htmlFor="risk">When to remind you</label>
        <select id="risk" className="input" value={s.riskTolerance} onChange={(e) => setS({ ...s, riskTolerance: Number(e.target.value) })}>
          <option value={0.05}>Early: shelves almost never empty</option><option value={0.1}>Balanced</option><option value={0.2}>Late: fewer calls, some empty shelves</option>
        </select>
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {saved && <p className="note" role="status">Saved.</p>}
      <button className="btn main wide" disabled={pending}>{first ? "Save and add shops" : "Save settings"}</button>
    </form>
  );
}

export function ImportForm() {
  const { run, pending, error } = useAct();
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ added: number; skipped: { row: number; reason: string }[] } | null>(null);
  const rows = useMemo(() => shopsFromCsv(text), [text]);
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const out = await run(() => act("importShops", { rows }));
      if (out) { setResult(out); setText(""); }
    }}>
      <div className="field">
        <label htmlFor="file">Choose a CSV file</label>
        <input id="file" type="file" accept=".csv,text/csv,text/plain" className="input" onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? "")} />
      </div>
      <div className="field">
        <label htmlFor="paste">Or paste from Excel or Google Sheets</label>
        <textarea id="paste" className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={"name, phone, area\nGanesh Stores, 9XXXXXXXXX, Camp"} />
        <p className="muted small">Columns it understands: name, owner, phone, area, address, lat, lng, notes. Only name is needed.</p>
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {result && (
        <div className="note" role="status">
          <p>{result.added} {result.added === 1 ? "shop" : "shops"} added.</p>
          {result.skipped.map((s) => <p key={s.row}>Row {s.row} skipped: {s.reason}</p>)}
        </div>
      )}
      <button className="btn main wide" disabled={pending || !rows.length}>{rows.length ? `Add ${rows.length} ${rows.length === 1 ? "shop" : "shops"}` : "Add shops"}</button>
    </form>
  );
}
