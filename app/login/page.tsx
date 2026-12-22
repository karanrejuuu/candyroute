import type { Metadata } from "next";
import { LoginForm } from "@/components/forms";
import { hasPin } from "@/lib/auth";
import { store } from "@/lib/server";

export const metadata: Metadata = { title: "Open" };
export const dynamic = "force-dynamic";

export default function Page() {
  const first = !hasPin(store());
  return (
    <main className="login">
      <div>
        <h1>CandyRoute</h1>
        <p className="muted">{first ? "Set a PIN to protect your shops' numbers and accounts." : "Calls, deliveries and stock."}</p>
      </div>
      <LoginForm first={first} />
    </main>
  );
}
