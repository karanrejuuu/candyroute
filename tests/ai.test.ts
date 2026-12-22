import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { CASES, matches, NOW } from "@/evals/notes.data";
import { ask, decide, toolDefinitions, type AssistantEvent } from "@/lib/ai/assistant";
import { clean, readNoteAI, readNoteBasic } from "@/lib/ai/notes";
import { Db } from "@/lib/db";
import { Store } from "@/lib/store";

const PRODUCTS = [{ id: 1, name: "Ginger candy" }, { id: 2, name: "Peanut candy" }];
type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
type Reply = { content: Block[]; stop_reason: string };

/** The real SDK over a fake network, so request building and stream parsing are exercised too. */
function fakeClaude(replies: Reply[]) {
  const requests: any[] = [];
  const headers: Headers[] = [];
  const client = new Anthropic({
    apiKey: "test", maxRetries: 0,
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init!.body));
      requests.push(body);
      headers.push(new Headers(init!.headers as HeadersInit));
      const reply = replies.shift();
      if (!reply) return new Response(JSON.stringify({ type: "error", error: { type: "api_error", message: "down" } }), { status: 500 });
      const message = { id: "msg_1", type: "message", role: "assistant", model: body.model, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
      if (!body.stream) return Response.json({ ...message, ...reply });
      const events: any[] = [{ type: "message_start", message: { ...message, content: [], stop_reason: null } }];
      reply.content.forEach((b, index) => {
        events.push({ type: "content_block_start", index, content_block: b.type === "text" ? { type: "text", text: "" } : { ...b, input: {} } });
        events.push({ type: "content_block_delta", index, delta: b.type === "text" ? { type: "text_delta", text: b.text } : { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
        events.push({ type: "content_block_stop", index });
      });
      events.push({ type: "message_delta", delta: { stop_reason: reply.stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }, { type: "message_stop" });
      return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    },
  });
  return { client, requests, headers };
}
const text = (t: string): Reply => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const call = (name: string, input: unknown): Reply => ({ content: [{ type: "tool_use", id: `toolu_${name}`, name, input }], stop_reason: "tool_use" });

describe("built-in note reader", () => {
  it.each(CASES.filter((c) => !c.hard))("$note", ({ note, want }) => {
    const got = readNoteBasic(note, NOW);
    expect(matches(got, want), JSON.stringify(got)).toBe(true);
  });
  it("never throws and never invents a negative or huge number", () => {
    for (const note of ["", "....", "99999999999 ginger left", "-5 ginger left", "call back", "🍬".repeat(50)]) {
      for (const l of [...readNoteBasic(note, NOW).counts]) expect(l.qty).toBeLessThanOrEqual(99_999);
    }
  });
});

describe("Claude note reader", () => {
  const good = { outcome: "answered", counts: [{ productId: 1, qty: 0 }], order: [{ productId: 1, qty: 20 }], deliverOn: "2026-12-25", callbackAt: "2026-12-21T17:00", unclear: "" };
  it("asks for structured output and converts Indian time", async () => {
    const { client, requests } = fakeClaude([text(JSON.stringify(good))]);
    const r = await readNoteAI(client, "note", PRODUCTS, NOW);
    expect(r).toMatchObject({ counts: [{ productId: 1, qty: 0 }], deliverOn: "2026-12-25", callbackAt: "2026-12-21T11:30:00.000Z" });
    expect(requests[0]).toMatchObject({ model: "claude-opus-5-6", output_config: { format: { type: "json_schema" } } });
    expect(requests[0].messages[0].content).toContain("Sunday 2026-12-20 11:00");
  });
  it("drops unusable values and says so", () => {
    const r = clean({ outcome: "answered", counts: [{ productId: 9, qty: 5 }], order: [{ productId: 1, qty: -3 }], deliverOn: "2020-01-01", callbackAt: "soon", unclear: "" }, PRODUCTS, NOW);
    expect(r).toMatchObject({ counts: [], order: [], deliverOn: null, callbackAt: null });
    expect(r.unclear).toMatch(/quantity.*call-back/);
  });
  it("refuses a cut-off reply", async () => {
    const { client } = fakeClaude([{ content: [{ type: "text", text: JSON.stringify(good) }], stop_reason: "refusal" }]);
    await expect(readNoteAI(client, "note", PRODUCTS, NOW)).rejects.toThrow();
  });
});

describe("assistant", () => {
  let store: Store;
  let events: AssistantEvent[];
  const emit = (e: AssistantEvent) => events.push(e);
  const cards = () => store.db.all<{ id: number; status: string }>("SELECT id, status FROM proposals");
  const order = { shopId: 1, dueOn: "2026-12-21", items: [{ productId: 1, qty: 20 }] };
  beforeEach(() => {
    store = new Store(new Db(":memory:"), () => NOW);
    store.addShop({ name: "Lucky Stores" });
    events = [];
  });

  it("proposes, changes nothing, then applies on approval", async () => {
    const { client, requests, headers } = fakeClaude([call("propose_order", order), text("Waiting for your approval.")]);
    await ask(client, store, "send lucky 20 ginger tomorrow", null, emit);
    expect(store.openDelivery(1)).toBeNull();
    expect(events.map((e) => e.type)).toEqual(["step", "text", "proposal", "done"]);
    expect(requests[1].messages.at(-1).content[0]).toMatchObject({ type: "tool_result", content: expect.stringContaining("Waiting for approval") });
    expect(headers[0]!.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");

    decide(store, 1, true);
    expect(store.openDelivery(1)).toMatchObject({ dueOn: "2026-12-21", items: [{ productId: 1, qty: 20 }] });
    expect(() => decide(store, 1, true)).toThrow(/already approved/);
  });

  it("rejecting changes nothing, and Claude is told next time without rewriting history", async () => {
    const a = fakeClaude([call("propose_order", order), text("Waiting.")]);
    await ask(a.client, store, "order please", null, emit);
    decide(store, 1, false);
    expect(store.openDelivery(1)).toBeNull();
    const b = fakeClaude([text("OK.")]);
    await ask(b.client, store, "and now?", 1, emit);
    const sent = b.requests[0].messages;
    expect(JSON.stringify(sent.at(-1))).toContain("The owner rejected this: Deliver 20 Ginger candy");
    const previous = a.requests[1].messages;
    expect(sent.slice(0, previous.length)).toEqual(previous);
  });

  it("sends bad tool input back as an error instead of acting on it", async () => {
    const { client, requests } = fakeClaude([call("propose_order", { ...order, shopId: 77 }), call("propose_order", { ...order, items: [{ productId: 1, qty: -4 }] }), call("drop_tables", {}), text("Sorry.")]);
    await ask(client, store, "x", null, emit);
    for (const r of requests.slice(1)) expect(r.messages.at(-1).content[0].is_error).toBe(true);
    expect(cards()).toEqual([]);
  });

  it("runs nothing from a reply that was cut short, and leaves no trace", async () => {
    const { client } = fakeClaude([call("propose_order", order), { ...call("propose_order", order), stop_reason: "max_tokens" }]);
    await expect(ask(client, store, "x", null, emit)).rejects.toThrow(/Stopped early/);
    expect(cards()).toEqual([]);
    expect(store.db.get<{ messages: string }>("SELECT messages FROM chats")!.messages).toBe("[]");
  });

  it("stops a loop that never finishes", async () => {
    const { client, requests } = fakeClaude(Array.from({ length: 20 }, () => call("get_today", {})));
    await expect(ask(client, store, "x", null, emit)).rejects.toThrow(/Too many steps/);
    expect(requests).toHaveLength(8);
  });

  it("re-checks the rules at approval time", async () => {
    const { client } = fakeClaude([call("propose_order", order), text("Waiting.")]);
    await ask(client, store, "x", null, emit);
    store.setShopActive(1, false);
    expect(() => decide(store, 1, true)).toThrow(/hidden/);
    expect(cards()[0]!.status).toBe("pending");
  });

  it("strict tool schemas use only supported keywords", () => {
    const walk = (s: any): void => {
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        expect(Object.keys(s.properties ?? {}).sort()).toEqual([...(s.required ?? [])].sort());
        Object.values(s.properties ?? {}).forEach(walk);
      }
      for (const k of ["minimum", "maximum", "exclusiveMinimum", "$schema", "maxItems"]) expect(s).not.toHaveProperty(k);
      if (s.items) walk(s.items);
    };
    toolDefinitions.forEach((t) => walk(t.input_schema));
  });
});
