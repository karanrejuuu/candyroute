/**
 * How well are call notes read? Every field must match exactly for a case to pass.
 *   npm run eval:notes            built-in reader, free
 *   npm run eval:notes -- --ai    Claude as well (needs a key, makes 28 small paid requests)
 */
import { CASES, matches, NOW } from "./notes.data";
import { aiReady, anthropic } from "@/lib/ai/client";
import { readNoteAI, readNoteBasic, type NoteReading } from "@/lib/ai/notes";

const PRODUCTS = [{ id: 1, name: "Ginger candy" }, { id: 2, name: "Peanut candy" }];

async function score(label: string, read: (note: string) => Promise<NoteReading>) {
  const results: { ok: boolean; hard: boolean; note: string; got: string }[] = new Array(CASES.length);
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let i = next++; i < CASES.length; i = next++) {
      const c = CASES[i]!;
      try {
        const got = await read(c.note);
        results[i] = { ok: matches(got, c.want), hard: !!c.hard, note: c.note, got: JSON.stringify(got) };
      } catch (e) {
        results[i] = { ok: false, hard: !!c.hard, note: c.note, got: String(e) };
      }
    }
  }));
  const rate = (rows: typeof results) => `${rows.filter((r) => r.ok).length}/${rows.length}`;
  console.log(`\n${label}: everyday ${rate(results.filter((r) => !r.hard))}, hard ${rate(results.filter((r) => r.hard))}`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  MISS ${r.note}\n       ${r.got}`);
}

await score("Built-in reader", async (note) => readNoteBasic(note, NOW));
if (process.argv.includes("--ai")) {
  if (aiReady()) await score("Claude", (note) => readNoteAI(anthropic(), note, PRODUCTS, NOW));
  else console.log("\nClaude: skipped, no ANTHROPIC_API_KEY set");
}
