import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { COOKIE, validSession } from "./auth";
import { db } from "./db";
import { Store, UserError } from "./store";

export const store = () => new Store(db());

/** Call first in every page. */
export async function pageStore(): Promise<Store> {
  const s = store();
  if (!validSession(s, (await cookies()).get(COOKIE)?.value)) redirect("/login");
  return s;
}

function sameSite(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Handler<C> = (req: NextRequest, store: Store, ctx: C) => Promise<Response> | Response;

/** Sign-in, cross-site protection and safe error messages for every API route. */
export function api<C>(handler: Handler<C>, options: { open?: boolean } = {}) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      const s = store();
      if (req.method !== "GET" && !sameSite(req)) throw new UserError("Blocked: request came from another site", 403);
      if (!options.open && !validSession(s, req.cookies.get(COOKIE)?.value)) throw new UserError("Please sign in again", 401);
      return await handler(req, s, ctx);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown): Response {
  if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof z.ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Check the form" }, { status: 400 });
  if (e instanceof SyntaxError) return NextResponse.json({ error: "Could not read that request" }, { status: 400 });
  console.error(e);
  return NextResponse.json({ error: "Something went wrong. Nothing was saved." }, { status: 500 });
}
