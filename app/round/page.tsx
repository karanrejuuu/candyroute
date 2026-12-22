import type { Metadata } from "next";
import Link from "next/link";
import { DeliverButton } from "@/components/DeliverButton";
import { Shell } from "@/components/Shell";
import { ShopMap, type MapPin } from "@/components/ShopMap";
import { OptimiseButton } from "@/components/forms";
import { Candy, LEVEL_COLOUR, LevelTag, Section } from "@/components/ui";
import { telUrl } from "@/lib/contact";
import { directionsUrl } from "@/lib/geo";
import { relativeDay } from "@/lib/money";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Map" };
export const dynamic = "force-dynamic";

export default async function Round({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const s = await pageStore();
  const all = (await searchParams).show === "all";
  const settings = s.settings();
  const depot = { lat: settings.depotLat, lng: settings.depotLng };
  const views = new Map(s.views(true).map((v) => [v.id, v]));
  const round = s.round();
  const products = new Map(s.products().map((p) => [p.id, p]));
  const say = (items: { productId: number; qty: number }[]) => items.map((i) => `${i.qty} ${products.get(i.productId)!.name}`).join(", ");
  const upcoming = s.deliveries("status = 'planned' AND due_on > ? ORDER BY due_on, id", round.day);
  const shown = [...views.values()].filter((v) => v.active && v.lat !== null);

  const pins: MapPin[] = all
    ? shown.map((v) => ({ id: v.id, lat: v.lat!, lng: v.lng!, name: v.name, href: `/shops/${v.id}`, colour: LEVEL_COLOUR[v.level], label: { out: "!", soon: "↓", ok: "✓", unknown: "?" }[v.level], detail: v.forecasts.map((f) => `${f.product.name}: about ${Math.round(f.stockNow)}`).join(", ") }))
    : round.stops.flatMap((d, i) => (d.shop.lat === null ? [] : [{ id: d.id, lat: d.shop.lat, lng: d.shop.lng!, name: d.shop.name, href: `/shops/${d.shopId}`, colour: "#0b5d45", label: String(i + 1), detail: say(d.items) }]));

  return (
    <Shell title="Map">
      <div className="actions">
        <Link className="btn" href="/round" aria-current={!all ? "true" : undefined} style={!all ? { background: "var(--go-soft)", borderColor: "var(--go)" } : undefined}>Today&apos;s round</Link>
        <Link className="btn" href="/round?show=all" aria-current={all ? "true" : undefined} style={all ? { background: "var(--go-soft)", borderColor: "var(--go)" } : undefined}>All shops</Link>
      </div>
      <ShopMap depot={depot} pins={pins} line={!all && round.planned} />
      {all ? (
        <div className="wrap"><LevelTag level="out" /><LevelTag level="soon" /><LevelTag level="ok" /><LevelTag level="unknown" /></div>
      ) : round.stops.length === 0 ? (
        <p className="sheet empty">{round.done.length ? `All ${round.done.length} deliveries are done.` : "No deliveries due today. Orders you take on calls will show here."}</p>
      ) : (
        <>
          <div className="section">
            <div className="wrap"><span>Load</span>{round.load.filter((l) => l.qty).map((l) => <Candy key={l.product.id} {...l} />)}</div>
            <p className="muted small">About {round.km.toFixed(1)} km in this order, there and back. The line shows the order of stops, not the exact roads.</p>
            <OptimiseButton planned={round.planned} />
          </div>
          <ol className="sheet">
            {round.stops.map((d, i) => {
              const shop = views.get(d.shopId)!;
              const tel = telUrl(shop.phone);
              return (
                <li className="row" key={d.id}>
                  <div className="wrap" style={{ flexWrap: "nowrap", alignItems: "flex-start", gap: 12 }}>
                    <span className="stopno num">{i + 1}</span>
                    <div>
                      <h3><Link className="rowlink" href={`/shops/${shop.id}`}>{shop.name}</Link></h3>
                      <p className="muted small">{[shop.address || shop.area, d.dueOn < round.day && `was due ${relativeDay(d.dueOn, round.day)}`, shop.lat === null && "no map position"].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                  <div className="wrap">{d.items.map((it) => <Candy key={it.productId} product={products.get(it.productId)!} qty={it.qty} />)}</div>
                  <div className="wrap trio">
                    <DeliverButton delivery={d} shop={shop} />
                    {shop.lat !== null && <a className="btn" href={directionsUrl({ lat: shop.lat, lng: shop.lng! })} target="_blank" rel="noreferrer">Directions</a>}
                    {tel && <a className="btn" href={tel}>Call</a>}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {!all && round.done.length > 0 && (
        <Section title="Done today"><ul className="sheet">{round.done.map((d) => <li className="row" key={d.id}><div className="line"><span>{views.get(d.shopId)!.name}</span><span className="muted small">{say(d.items)}</span></div></li>)}</ul></Section>
      )}
      {!all && upcoming.length > 0 && (
        <Section title="Coming up"><ul className="sheet">{upcoming.map((d) => <li key={d.id}><Link className="row rowlink" href={`/shops/${d.shopId}`}><span className="line"><span>{views.get(d.shopId)!.name}</span><span className="muted">{relativeDay(d.dueOn, round.day)}</span></span></Link></li>)}</ul></Section>
      )}
    </Shell>
  );
}
