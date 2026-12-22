import type { Metadata } from "next";
import Link from "next/link";
import { CallButtons } from "@/components/CallButtons";
import { Shell } from "@/components/Shell";
import { Section } from "@/components/ui";
import { pageStore } from "@/lib/server";
import type { CallTask } from "@/lib/store";
import { addDays, dayOf, niceDay, niceTime } from "@/lib/time";

export const metadata: Metadata = { title: "Calls" };
export const dynamic = "force-dynamic";

const TAGS: Record<CallTask["kind"], [string, string]> = {
  callback: ["soon", "Promised"], out: ["out", "Empty"], retry: ["", "Try again"], low: ["soon", "Low"], new: ["", "New"],
};

export default async function Calls() {
  const s = await pageStore();
  const { businessName, leadDays } = s.settings();
  const views = s.views();
  const queue = s.callQueue(views);
  const queued = new Set(queue.map((q) => q.shop.id));
  const today = s.today();
  const week = addDays(today, 7);
  const later = views.filter((v) => !queued.has(v.id) && !v.open)
    .map((v) => {
      const cb = s.openCallback(v.id);
      const by = v.forecasts.map((f) => f.callBy).filter((d): d is string => d !== null).sort()[0] ?? null;
      return cb ? { v, day: dayOf(cb.dueAt), when: `Asked for ${niceTime(cb.dueAt)}` } : { v, day: by, when: by ? niceDay(by) : "" };
    })
    .filter((x) => x.day !== null && x.day > today && x.day <= week).sort((a, b) => a.day!.localeCompare(b.day!));

  return (
    <Shell title="Calls" sub={queue.length ? "Most urgent first" : undefined}>
      {queue.length === 0 ? <p className="sheet empty">{views.length ? "Nobody needs a call today." : "Add shops first, and the ones to call will show here."}</p> : (
        <ol className="sheet">
          {queue.map((t) => (
            <li className="row" key={t.shop.id}>
              <div>
                <div className="line"><h3><Link className="rowlink" href={`/shops/${t.shop.id}`}>{t.shop.name}</Link></h3><span className={`tag ${TAGS[t.kind][0]}`}>{TAGS[t.kind][1]}</span></div>
                <p>{t.reason}</p>
                <p className="muted small">{[t.dueAt && niceTime(t.dueAt), t.shop.owner, t.shop.area].filter(Boolean).join(" · ")}</p>
                {t.shop.notes && <p className="muted small">{t.shop.notes}</p>}
              </div>
              <CallButtons shop={t.shop} business={businessName} leadDays={leadDays} />
            </li>
          ))}
        </ol>
      )}
      {later.length > 0 && (
        <Section title="Coming up this week">
          <ul className="sheet">{later.map(({ v, when }) => <li key={v.id}><Link className="row rowlink" href={`/shops/${v.id}`}><span className="line"><span>{v.name}</span><span className="muted">{when}</span></span></Link></li>)}</ul>
        </Section>
      )}
    </Shell>
  );
}
