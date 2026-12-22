"use client";
import { act, ActError, type ActionInput } from "./act";

/**
 * Deliveries marked while there is no signal wait on this phone and send themselves later.
 * Each carries a request id, so sending one twice cannot count it twice.
 */
export interface Waiting { label: string; input: ActionInput<"markDelivered">; problem?: string }

const KEY = "candy-outbox";
const EMPTY: Waiting[] = [];
let cachedText: string | null = null;
let cached: Waiting[] = EMPTY;
const listeners = new Set<() => void>();

export function readOutbox(): Waiting[] {
  const text = localStorage.getItem(KEY);
  if (text !== cachedText) {
    cachedText = text;
    try {
      cached = text ? (JSON.parse(text) as Waiting[]) : EMPTY;
    } catch {
      cached = EMPTY;
    }
  }
  return cached;
}
export const serverOutbox = () => EMPTY;

function write(items: Waiting[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l());
}
export function subscribe(l: () => void) {
  listeners.add(l);
  addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    removeEventListener("storage", l);
  };
}
export const dropWaiting = (id: number) => write(readOutbox().filter((w) => w.input.id !== id));

/** Sends now if possible. Returns false when it was kept for later. */
export async function deliver(item: Waiting): Promise<boolean> {
  try {
    await act("markDelivered", item.input);
    return true;
  } catch (e) {
    // The server said no: show why. Anything else means it may not have arrived, so keep it.
    if (e instanceof ActError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) throw e;
    write([...readOutbox().filter((w) => w.input.id !== item.input.id), item]);
    return false;
  }
}

let flushing = false;
/** Returns how many were sent. */
export async function flush(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of readOutbox().filter((w) => !w.problem)) {
      try {
        await act("markDelivered", item.input);
        dropWaiting(item.input.id);
        sent++;
      } catch (e) {
        if (!(e instanceof ActError) || e.status === 0 || e.status >= 500 || e.status === 401 || e.status === 429) break;
        write(readOutbox().map((w) => (w.input.id === item.input.id ? { ...w, problem: e.message } : w)));
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
