import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toCsv } from "@/lib/csv";
import { api } from "@/lib/server";
import { UserError, type Store } from "@/lib/store";
import { dayOf } from "@/lib/time";

const file = (body: string | Uint8Array<ArrayBuffer>, name: string, type: string) =>
  new Response(body, { headers: { "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });

function backup(store: Store): Uint8Array<ArrayBuffer> {
  const dir = mkdtempSync(join(tmpdir(), "candyroute-"));
  try {
    const path = join(dir, "backup.db");
    store.db.run("VACUUM INTO ?", path);
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const GET = api<{ params: Promise<{ what: string }> }>(async (_req, store, { params }) => {
  const { what } = await params;
  const today = store.today();
  if (what === "backup") return file(backup(store), `candyroute-${today}.db`, "application/vnd.sqlite3");
  if (what === "shops") {
    const rows = store.views(true).map((v) => [v.name, v.owner, v.phone, v.area, v.address, v.lat, v.lng, v.notes, v.balancePaise / 100]);
    return file(`\uFEFF${toCsv([["name", "owner", "phone", "area", "address", "lat", "lng", "notes", "owes"], ...rows])}`, `shops-${today}.csv`, "text/csv; charset=utf-8");
  }
  if (what === "deliveries") {
    const names = new Map(store.products().map((p) => [p.id, p.name]));
    const rows = store.deliveries("status = 'delivered' ORDER BY delivered_at").flatMap((d) =>
      d.items.map((i) => [dayOf(d.deliveredAt!), store.shop(d.shopId).name, names.get(i.productId) ?? "", i.qty, i.pricePaise / 100, (i.qty * i.pricePaise) / 100]));
    return file(`\uFEFF${toCsv([["date", "shop", "product", "packets", "price", "amount"], ...rows])}`, `deliveries-${today}.csv`, "text/csv; charset=utf-8");
  }
  throw new UserError("Nothing to download there", 404);
});
