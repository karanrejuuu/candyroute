import { defineConfig } from "@playwright/test";

const dist = ".next-e2e";
const server = (port: number, script: string, env: Record<string, string>) => ({
  command: `tsx tests/e2e/server.ts ${script}`, url: `http://localhost:${port}/login`, reuseExistingServer: false, timeout: 60_000,
  env: { PORT: String(port), NEXT_DIST_DIR: dist, ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", AI_ENABLED: "", ...env },
});

/** Run `npm run build:e2e` first. Two servers: one full of demo shops, one brand new. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  reporter: "list",
  use: { baseURL: "http://localhost:3201", viewport: { width: 390, height: 844 }, trace: "retain-on-failure" },
  webServer: [
    server(3201, "demo", { APP_PIN: "1234", ANTHROPIC_API_KEY: "fake", ANTHROPIC_BASE_URL: "http://127.0.0.1:3203" }),
    server(3202, "empty", { APP_PIN: "" }),
  ],
});
