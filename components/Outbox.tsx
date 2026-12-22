"use client";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { dropWaiting, flush, readOutbox, serverOutbox, subscribe } from "@/lib/outbox";

export const useOutbox = () => useSyncExternalStore(subscribe, readOutbox, serverOutbox);

/** Sends waiting deliveries whenever the connection returns, and shows what is still waiting. */
export function Outbox() {
  const router = useRouter();
  const waiting = useOutbox();
  const count = waiting.length;
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  useEffect(() => {
    const go = () => void flush().then((sent) => sent && router.refresh());
    go();
    if (!count) return;
    addEventListener("online", go);
    const timer = setInterval(go, 20_000);
    return () => {
      removeEventListener("online", go);
      clearInterval(timer);
    };
  }, [count, router]);

  if (!count) return null;
  const pending = waiting.filter((w) => !w.problem);
  return (
    <div className="waiting" role="status">
      <div>
        {pending.length > 0 && <p>No signal. {pending.length === 1 ? `${pending[0]!.label} is` : `${pending.length} deliveries are`} saved on this phone and will send by {pending.length === 1 ? "itself" : "themselves"}.</p>}
        {waiting.filter((w) => w.problem).map((w) => (
          <div className="line" key={w.input.id}>
            <p>{w.label} was not saved: {w.problem}</p>
            <button className="btn" onClick={() => dropWaiting(w.input.id)}>Remove</button>
          </div>
        ))}
      </div>
    </div>
  );
}
