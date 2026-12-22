"use client";
import { useState } from "react";
import { stockMessage, telUrl, whatsappUrl } from "@/lib/contact";
import type { ShopView } from "@/lib/store";
import { CallPanel } from "./CallPanel";

/** Phone, message, and write down what they said. */
export function CallButtons({ shop, business, leadDays }: { shop: ShopView; business: string; leadDays: number }) {
  const [open, setOpen] = useState(false);
  const tel = telUrl(shop.phone);
  const wa = whatsappUrl(shop.phone, stockMessage(shop.owner, business, shop.forecasts.map((f) => f.product.name), shop.language));
  return (
    <>
      <div className="actions">
        {tel && <a className="btn main" href={tel}>Call</a>}
        {wa && <a className="btn" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
        <button className={`btn ${tel ? "" : "main"}`} onClick={() => setOpen(true)}>Log call</button>
      </div>
      {!tel && <p className="muted small">No phone number saved for this shop.</p>}
      {open && <CallPanel shop={shop} leadDays={leadDays} onClose={() => setOpen(false)} />}
    </>
  );
}
