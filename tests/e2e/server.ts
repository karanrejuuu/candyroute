/** Starts the built app on a throwaway database, plus a stand-in for the Claude API. */
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Db } from "@/lib/db";
import { seedDemo } from "@/lib/seed";
import { addDays, dayOf } from "@/lib/time";

const path = join(mkdtempSync(join(tmpdir(), "candyroute-e2e-")), "test.db");
if (process.argv[2] === "demo") {
  const db = new Db(path);
  seedDemo(db);
  db.raw.close();

  createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      // Note reading is refused, which proves the app falls back to its own reader.
      if (!body.stream) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "not today" } }));
      }
      const last = body.messages.at(-1).content;
      const answered = last.some((b: { type: string }) => b.type === "tool_result");
      const block = answered
        ? { start: { type: "text", text: "" }, delta: { type: "text_delta", text: "An order for Green Leaf Mart is waiting for your approval." } }
        : {
            start: { type: "tool_use", id: "toolu_1", name: "propose_order", input: {} },
            delta: { type: "input_json_delta", partial_json: JSON.stringify({ shopId: 14, dueOn: addDays(dayOf(new Date()), 2), items: [{ productId: 1, qty: 15 }] }) },
          };
      const events = [
        { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: block.start },
        { type: "content_block_delta", index: 0, delta: block.delta },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: answered ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } },
        { type: "message_stop" },
      ];
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
    });
  }).listen(3203, "127.0.0.1");
}

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", process.env.PORT!], {
  stdio: "inherit", env: { ...process.env, DATABASE_PATH: path },
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { child.kill(s); process.exit(0); });
