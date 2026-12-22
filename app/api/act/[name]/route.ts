import { NextResponse } from "next/server";
import { actions, type ActionName } from "@/lib/actions";
import { api } from "@/lib/server";
import { UserError, type Store } from "@/lib/store";

export const POST = api<{ params: Promise<{ name: string }> }>(async (req, store, { params }) => {
  const { name } = await params;
  if (!Object.hasOwn(actions, name)) throw new UserError("Unknown action", 404);
  const body: unknown = await req.json();
  if (typeof body !== "object" || body === null) throw new UserError("Could not read that request");
  // Each action checks its own input, so the untyped body is safe to hand over.
  const run = actions[name as ActionName] as (s: Store, input: unknown) => unknown;
  return NextResponse.json(await run(store, body));
});
