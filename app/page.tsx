import Link from "next/link";
import { CallButtons } from "@/components/CallButtons";
import { Shell } from "@/components/Shell";
import { Candy, Icon, Section } from "@/components/ui";
import { pageStore } from "@/lib/server";
import { rupees } from "@/lib/money";
import { niceDay } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Today() {
  const s = await pageStore();
  const settings = s.settings();
  const views = s.views();
  const queue = s.callQueue(views);
  const round = s.round();
  const total = round.stops.length + round.done.length;
  const owing = s.views(true).filter((v) => v.balancePaise > 0).sort((a, b) => b.balancePaise - a.balancePaise);
  const stock = s.warehouse();
  const next = queue[0];

  return (
    <Shell title={settings.businessName} sub={niceDay(s.today())}
      action={<Link className="btn" href="/settings" aria-label="Stock and settings"><Icon name="settings" /></Link>}>
      {views.length === 0 ? (
        <div className="sheet pad section">
          <h2>Add your shops</h2>
          <p>Once they are in, this page tells you who to phone, what to load, and who owes you.</p>
          <div className="actions"><Link className="btn main" href="/shops/new">Add one shop</Link><Link className="btn" href="/shops/import">Add a list</Link></div>
        </div>
      ) : (
        <>
          <Section title={queue.length ? `${queue.length} to call` : "Calls"} aside={queue.length > 1 && <Link href="/calls">See all</Link>}>
            {next ? (
              <div className="sheet row">
                <div><h3><Link className="rowlink" href={`/shops/${next.shop.id}`}>{next.shop.name}</Link></h3><p>{next.reason}</p></div>
                <CallButtons shop={next.shop} business={settings.businessName} leadDays={settings.leadDays} />
              </div>
            ) : <p className="sheet empty">Nobody needs a call today.</p>}
          </Section>

          <Section title="Deliveries" aside={total > 0 && <Link href="/round">Open map</Link>}>
            {total === 0 ? <p className="sheet empty">No deliveries due today.</p> : (
              <div className="sheet row">
                <div className="line"><strong>{round.done.length} of {total} done</strong>{round.stops.length > 0 && <span className="muted">about {round.km.toFixed(0)} km</span>}</div>
                <div className="bar" role="progressbar" aria-label="Deliveries done" aria-valuenow={round.done.length} aria-valuemax={total}><i style={{ width: `${(100 * round.done.length) / total}%` }} /></div>
                {round.stops.length > 0 && <div className="wrap"><span>Load</span>{round.load.filter((l) => l.qty).map((l) => <Candy key={l.product.id} {...l} />)}</div>}
              </div>
            )}
          </Section>

          <Section title="Warehouse" aside={<Link href="/settings#stock">Add stock</Link>}>
            <div className="sheet">
              {stock.map((w) => {
                const free = w.onHand - w.promised;
                return (
                  <div className="row" key={w.product.id}>
                    <div className="line">
                      <span><h3>{w.product.name}</h3><span className="muted small">{w.promised} promised to shops</span></span>
                      <span className="big num">{w.onHand}</span>
                    </div>
                    {w.onHand < 0 ? <p className="note bad">More was delivered than recorded as received. Count the warehouse and set it right.</p>
                      : free < 0 ? <p className="note bad">{-free} short for the orders you have taken.</p> : null}
                  </div>
                );
              })}
            </div>
          </Section>

          <Section title="Money to collect" aside={<strong className="num">{rupees(owing.reduce((t, v) => t + v.balancePaise, 0))}</strong>}>
            {owing.length === 0 ? <p className="sheet empty">Nobody owes you anything.</p> : (
              <ul className="sheet">
                {owing.slice(0, 4).map((v) => <li key={v.id}><Link className="row rowlink" href={`/shops/${v.id}`}><span className="line"><span>{v.name}</span><span className="num">{rupees(v.balancePaise)}</span></span></Link></li>)}
                {owing.length > 4 && <li><Link className="row" href="/shops?sort=owes">All {owing.length} shops</Link></li>}
              </ul>
            )}
          </Section>
        </>
      )}
    </Shell>
  );
}
