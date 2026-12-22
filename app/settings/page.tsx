import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { LogoutButton, SettingsForm, StockForm } from "@/components/forms";
import { Section } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Stock and settings" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const s = await pageStore();
  const first = !s.isConfigured();
  return (
    <Shell title={first ? "Set up your business" : "Stock and settings"}>
      {!first && <div id="stock"><Section title="Warehouse stock"><StockForm key={JSON.stringify(s.products())} rows={s.warehouse()} /></Section></div>}
      <Section title="Business"><div className="sheet pad"><SettingsForm settings={s.settings()} first={first} /></div></Section>
      {!first && (
        <>
          <Section title="Your data">
            <p className="muted">Download a backup every week and keep it somewhere safe.</p>
            <div className="wrap"><a className="btn" href="/api/export/backup" download>Full backup</a><a className="btn" href="/api/export/shops" download>Shops for Excel</a><a className="btn" href="/api/export/deliveries" download>Deliveries for Excel</a></div>
          </Section>
          <p className="muted">AI assistant: {aiReady() ? "on" : "off, no key set"}.</p>
          <div><LogoutButton /></div>
        </>
      )}
    </Shell>
  );
}
