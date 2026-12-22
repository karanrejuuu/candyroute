import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CallButtons } from "@/components/CallButtons";
import { DeliverButton } from "@/components/DeliverButton";
import { ShelfChart } from "@/components/ShelfChart";
import { Shell } from "@/components/Shell";
import { HideShopButton, PaymentButton } from "@/components/forms";
import { Candy, LevelTag, Section } from "@/components/ui";
import { moneyMessage, whatsappUrl } from "@/lib/contact";
import { shelfSeries } from "@/lib/forecast";
import { directionsUrl } from "@/lib/geo";
import { relativeDay, rupees } from "@/lib/money";
import { pageStore } from "@/lib/server";
import type { Store } from "@/lib/store";
import { DAY_MS, dayOf, niceDay, niceTime } from "@/lib/time";

export const metadata: Metadata = { title: "Shop" };
export const dynamic = "force-dynamic";

const CONFIDENCE = { low: "Rough guess: needs a couple more counts", medium: "Fair estimate", high: "Good estimate" };

export default async function ShopPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await pageStore();
  const id = Number((await params).id);
  const shop = s.views(true).find((v) => v.id === id);
  if (!shop) notFound();
  const settings = s.settings();
  const now = s.now();
  const today = s.today();
  const callback = s.openCallback(id);
  const history = s.history(id);
  const remind = shop.balancePaise > 0 ? whatsappUrl(shop.phone, moneyMessage(shop.owner, settings.businessName, rupees(shop.balancePaise), shop.language)) : null;

  return (
    <Shell title={shop.name} sub={[shop.owner, shop.area].filter(Boolean).join(" · ")} action={<Link className="btn" href={`/shops/${id}/edit`}>Edit</Link>}>
      <div className="section">
        <div className="wrap"><LevelTag level={shop.level} />{!shop.active && <span className="tag">Hidden</span>}</div>
        {shop.active === 1 && <CallButtons shop={shop} business={settings.businessName} leadDays={settings.leadDays} />}
        {callback && <p className="note warn">Call back {niceTime(callback.dueAt)}{callback.reason && `: ${callback.reason}`}</p>}
        {shop.notes && <p className="note">{shop.notes}</p>}
      </div>

      {shop.open && (
        <Section title={`Delivery ${relativeDay(shop.open.dueOn, today)}`}>
          <div className="sheet row">
            <div className="wrap">{shop.open.items.map((i) => <Candy key={i.productId} product={shop.forecasts.find((f) => f.product.id === i.productId)!.product} qty={i.qty} />)}</div>
            <div className="wrap">
              <DeliverButton delivery={shop.open} shop={shop} />
              {shop.lat !== null && <a className="btn" href={directionsUrl({ lat: shop.lat, lng: shop.lng! })} target="_blank" rel="noreferrer">Directions</a>}
            </div>
          </div>
        </Section>
      )}

      <Section title="On their shelf">
        <div className="sheet">
          {shop.forecasts.map((f) => (
            <div className="row" key={f.product.id}>
              <div className="line">
                <span><h3>{f.product.name}</h3><span className="muted small">sells about {f.perDay.toFixed(1)} a day</span></span>
                <span className="big num">{f.lastCountAt || f.runsOutOn ? `~${Math.round(f.stockNow)}` : "?"}</span>
              </div>
              <p>
                {f.emptyNow >= 0.5 ? "Has probably run out." : f.runsOutOn ? `Likely to finish ${relativeDay(f.runsOutOn, today)} (${niceDay(f.runsOutOn)}).` : f.lastCountAt ? "Plenty for the next three months." : "Ask how many they have."}
                {!shop.open && f.callBy && f.lastCountAt && (f.callBy > today ? ` Call by ${niceDay(f.callBy)}.` : " Call now.")}
              </p>
              {f.lastCountAt && (
                <ShelfChart name={f.product.name} colour={f.product.colour} now={now.getTime()} from={now.getTime() - 30 * DAY_MS} to={now.getTime() + 14 * DAY_MS}
                  series={shelfSeries(s.stockEventsFor(id, f.product.id), f.perDay, now, 30, 14)} />
              )}
              <p className="muted small">{f.lastCountAt ? `Dots are real counts, last one ${relativeDay(dayOf(f.lastCountAt), today)}. Dashes are the forecast. ` : ""}{CONFIDENCE[f.confidence]}.</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Money">
        <div className="sheet row">
          <div className="line"><span>{shop.balancePaise > 0 ? "They owe" : shop.balancePaise < 0 ? "Paid in advance" : "Nothing owed"}</span>{shop.balancePaise !== 0 && <span className="big num">{rupees(Math.abs(shop.balancePaise))}</span>}</div>
          <div className="wrap"><PaymentButton shopId={id} balancePaise={shop.balancePaise} />{remind && <a className="btn" href={remind} target="_blank" rel="noreferrer">Remind on WhatsApp</a>}</div>
        </div>
      </Section>

      <Section title="History">
        {history.length === 0 ? <p className="sheet empty">Calls, deliveries and payments will show here.</p> : <History rows={history.slice(0, 8)} />}
        {history.length > 8 && <details><summary>Older</summary><div style={{ marginTop: 10 }}><History rows={history.slice(8)} /></div></details>}
      </Section>
      <HideShopButton id={id} active={shop.active === 1} />
    </Shell>
  );
}

function History({ rows }: { rows: ReturnType<Store["history"]> }) {
  return (
    <ul className="sheet">
      {rows.map((h, i) => <li className="row" key={i} style={{ gap: 2 }}><span>{h.text}</span>{h.note && <span>“{h.note}”</span>}<span className="muted small">{niceTime(h.at)}</span></li>)}
    </ul>
  );
}
