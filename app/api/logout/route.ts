import { NextResponse } from "next/server";
import { COOKIE } from "@/lib/auth";
import { api } from "@/lib/server";

export const POST = api(() => {
  const res = NextResponse.json({});
  res.cookies.delete(COOKIE);
  return res;
});
