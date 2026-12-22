import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { LevelTag } from "@/components/ui";
import { rupees } from "@/lib/money";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Shops" };
export const dynamic = "force-dynamic";

export default async function Shops({ searchParams }: { searchParams: Promise<{ q?: string; sort?: string }> }) {
  const s = await pageStore();
  const { q = "", sort } = await searchParams;
  const all = s.views(true);
  const needle = String(q).trim().toLowerCase();
  const found = all.filter((v) => `${v.name} ${v.owner} ${v.area} ${v.phone}`.toLowerCase().includes(needle));
  if (sort === "owes") found.sort((a, b) => b.balancePaise - a.balancePaise);
  found.sort((a, b) => b.active - a.active);
  return (
    <Shell title="Shops" sub={`${all.filter((v) => v.active).length} active`} action={<Link className="btn main" href="/shops/new">Add shop</Link>}>
      <form className="askbar" style={{ position: "static", padding: 0 }}>
        <input className="input" type="search" name="q" defaultValue={q} placeholder="Name, owner or area" aria-label="Search shops" />
        {sort && <input type="hidden" name="sort" value={sort} />}
        <button className="btn">Search</button>
      </form>
      {found.length === 0 ? <p className="sheet empty">{all.length ? "No shop matches that." : "No shops yet."}</p> : (
        <ul className="sheet">
          {found.map((v) => (
            <li key={v.id}>
              <Link className="row rowlink" href={`/shops/${v.id}`} style={v.active ? undefined : { opacity: 0.6 }}>
                <span className="line">
                  <span><h3>{v.name}</h3><span className="muted small">{[v.area, v.balancePaise > 0 && `owes ${rupees(v.balancePaise)}`].filter(Boolean).join(" · ")}</span></span>
                  {v.active ? <LevelTag level={v.level} /> : <span className="tag">Hidden</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p><Link href="/shops/import">Add many shops from a list</Link></p>
    </Shell>
  );
}
