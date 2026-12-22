import type { Metadata } from "next";
import { Chat } from "@/components/Chat";
import { Shell } from "@/components/Shell";
import { aiReady } from "@/lib/ai/client";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Ask" };
export const dynamic = "force-dynamic";
export default async function Page() {
  await pageStore();
  const ready = aiReady();
  return (
    <Shell title="Ask">
      {!ready && (
        <div className="note warn">
          <p><strong>The assistant needs an AI key.</strong> Put <code>ANTHROPIC_API_KEY</code> in the <code>.env.local</code> file and restart the app.</p>
          <p>Everything else works without it: calls, reminders, the map, deliveries, and filling the form from a note.</p>
        </div>
      )}
      <Chat ready={ready} />
    </Shell>
  );
}
