"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { act, useAct } from "@/lib/act";
import type { Shop } from "@/lib/store";
import { LocationField } from "./LocationField";

export function ShopForm({ shop, centre }: { shop: Shop | null; centre: { lat: number; lng: number } }) {
  const router = useRouter();
  const { run, pending, error } = useAct();
  const [f, setF] = useState({
    name: shop?.name ?? "", owner: shop?.owner ?? "", phone: shop?.phone ?? "", area: shop?.area ?? "", address: shop?.address ?? "",
    language: shop?.language ?? ("en" as const), notes: shop?.notes ?? "",
  });
  const [at, setAt] = useState(shop && shop.lat !== null && shop.lng !== null ? { lat: shop.lat, lng: shop.lng } : null);
  const text = (key: "name" | "owner" | "phone" | "area" | "address", label: string, extra = {}) => (
    <div className="field">
      <label htmlFor={key}>{label}</label>
      <input id={key} className="input" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...extra} />
    </div>
  );
  async function save() {
    const out = await run(() => act("saveShop", { id: shop?.id ?? null, shop: { ...f, lat: at?.lat ?? null, lng: at?.lng ?? null } }));
    if (out) router.push(`/shops/${out.id}`);
  }
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {text("name", "Shop name", { required: true, maxLength: 120 })}
      {text("phone", "Phone number", { type: "tel", autoComplete: "off" })}
      <div className="two">{text("owner", "Owner")}{text("area", "Area")}</div>
      {text("address", "Address")}
      <LocationField label="Position on the map" value={at} onChange={setAt} centre={centre} />
      <div className="field">
        <label htmlFor="language">WhatsApp messages in</label>
        <select id="language" className="input" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value as "en" | "hi" })}>
          <option value="en">English</option><option value="hi">हिन्दी</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="notes">Notes</label>
        <textarea id="notes" className="input" maxLength={1000} placeholder="Closed on Mondays. Ask for the son." value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      <button className="btn main wide" disabled={pending}>{pending ? "Saving…" : "Save shop"}</button>
    </form>
  );
}
