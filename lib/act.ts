"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import type { ActionName, Actions } from "./actions";

export class ActError extends Error {
  /** 0 means the server was never reached. */
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
export type ActionInput<N extends ActionName> = Parameters<Actions[N]>[1];
export type ActionOutput<N extends ActionName> = Awaited<ReturnType<Actions[N]>>;

export async function act<N extends ActionName>(name: N, input: ActionInput<N>): Promise<ActionOutput<N>> {
  return post(`/api/act/${name}`, input) as Promise<ActionOutput<N>>;
}

export async function post(url: string, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ActError("No connection. Check the internet and try again.", 0);
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ActError(data?.error ?? "Something went wrong. Try again.", res.status);
  return data;
}

/** Runs an action, tracks progress, shows its error, and refreshes the page data afterwards. */
export function useAct() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setPending(true);
    setError("");
    try {
      const out = await work();
      // `false` means it was kept on the phone. Refreshing with no signal would lose the page.
      if (out !== false) router.refresh();
      return out;
    } catch (e) {
      if (e instanceof ActError && e.status === 401) router.push("/login");
      setError(e instanceof Error ? e.message : "Something went wrong");
      return undefined;
    } finally {
      setPending(false);
    }
  }, [router]);
  return { run, pending, error, setError };
}

export const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
