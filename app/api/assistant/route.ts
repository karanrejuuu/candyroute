import { z } from "zod";
import { ask, type AssistantEvent } from "@/lib/ai/assistant";
import { aiErrorMessage, aiReady, anthropic } from "@/lib/ai/client";
import { api } from "@/lib/server";
import { UserError } from "@/lib/store";

const body = z.object({ question: z.string().trim().min(1, "Type a question").max(2000), chatId: z.number().int().positive().nullable() });

/** Streams one JSON event per line. */
export const POST = api(async (req, store) => {
  const { question, chatId } = body.parse(await req.json());
  if (!aiReady()) throw new UserError("AI is not set up yet", 503);
  const encoder = new TextEncoder();
  const stop = new AbortController();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: AssistantEvent) => {
        if (!stop.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      };
      try {
        await ask(anthropic(), store, question, chatId, emit, stop.signal);
      } catch (e) {
        if (!(e instanceof UserError)) console.error("Assistant failed:", e);
        emit({ type: "error", message: e instanceof UserError ? e.message : aiErrorMessage(e) });
      }
      if (!stop.signal.aborted) controller.close();
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});
