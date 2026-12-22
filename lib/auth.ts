import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { UserError, type Store } from "./store";

export const COOKIE = "candy_session";
export const SESSION_SECONDS = 60 * 60 * 24 * 60;

const hash = (pin: string, salt: string) => scryptSync(pin, salt, 32).toString("hex");
const equal = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function hasPin(store: Store): boolean {
  return Boolean(process.env.APP_PIN) || store.setting("pin") !== undefined;
}

/** First run only. A hosted copy should set APP_PIN instead, so a stranger cannot get here first. */
export function setPin(store: Store, pin: string) {
  if (hasPin(store)) throw new UserError("A PIN is already set", 409);
  if (process.env.REQUIRE_APP_PIN === "1") throw new UserError("Set APP_PIN on the server first", 403);
  if (!/^\d{6,12}$/.test(pin)) throw new UserError("Use 6 to 12 digits");
  const salt = randomBytes(16).toString("hex");
  store.setSetting("pin", `${salt}:${hash(pin, salt)}`);
}

// One household uses this app, so one shared counter is enough and cannot be dodged by changing IP.
let failures = 0;
let lockedUntil = 0;

export function checkPin(store: Store, pin: string) {
  const now = Date.now();
  if (now < lockedUntil) throw new UserError(`Too many wrong PINs. Wait ${Math.ceil((lockedUntil - now) / 1000)} seconds.`, 429);
  const env = process.env.APP_PIN;
  let ok: boolean;
  if (env) {
    ok = equal(hash(pin, "env"), hash(env, "env"));
  } else {
    const [salt, saved] = (store.setting("pin") ?? ":").split(":") as [string, string];
    ok = saved !== "" && equal(hash(pin, salt), saved);
  }
  if (ok) {
    failures = 0;
    return;
  }
  failures++;
  if (failures >= 5) lockedUntil = now + Math.min(3600, 30 * 2 ** (failures - 5)) * 1000;
  throw new UserError("That PIN is not right", 401);
}

function secret(store: Store): string {
  let s = store.setting("session_secret");
  if (!s) store.setSetting("session_secret", (s = randomBytes(32).toString("hex")));
  return s;
}
/** Includes the PIN, so changing it signs every phone out. */
const sign = (store: Store, expires: string) =>
  createHmac("sha256", `${secret(store)}:${process.env.APP_PIN ?? store.setting("pin")}`).update(expires).digest("hex");

export function newSession(store: Store): string {
  const expires = String(Date.now() + SESSION_SECONDS * 1000);
  return `${expires}.${sign(store, expires)}`;
}
export function validSession(store: Store, cookie: string | undefined): boolean {
  const [expires, mac] = (cookie ?? "").split(".");
  if (!expires || !mac || !hasPin(store)) return false;
  return equal(mac, sign(store, expires)) && Number(expires) > Date.now();
}
