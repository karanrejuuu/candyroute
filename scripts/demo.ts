/** Builds a fresh demo database and starts the app on it. Never touches real data. */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { Db } from "@/lib/db";
import { seedDemo } from "@/lib/seed";

const path = "data/demo.db";
for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
const db = new Db(path);
seedDemo(db);
db.raw.close();

const port = process.env.PORT ?? "3100";
console.log(`Demo shops ready. Open http://localhost:${port} (PIN: 1234)`);
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", process.env.DEMO_PRODUCTION ? "start" : "dev", "-p", port], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_PATH: path, APP_PIN: "1234", NEXT_DIST_DIR: process.env.NEXT_DIST_DIR ?? ".next-demo" },
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => child.kill(s));
