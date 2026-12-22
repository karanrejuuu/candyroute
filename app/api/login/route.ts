import { NextResponse } from "next/server";
import { z } from "zod";
import { checkPin, COOKIE, hasPin, newSession, SESSION_SECONDS, setPin } from "@/lib/auth";
import { api } from "@/lib/server";

export const POST = api(async (req, store) => {
  const { pin } = z.object({ pin: z.string().min(1, "Enter your PIN").max(64) }).parse(await req.json());
  if (hasPin(store)) checkPin(store, pin);
  else setPin(store, pin);
  const res = NextResponse.json({ next: store.isConfigured() ? "/" : "/settings" });
  const https = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https");
  res.cookies.set(COOKIE, newSession(store), { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: SESSION_SECONDS });
  return res;
}, { open: true });
