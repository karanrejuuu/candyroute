import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-6";
/** If a safety check declines a request, Anthropic retries it on a suitable model. */
export const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

/** Set AI_ENABLED=1 to use an `ant auth login` sign-in instead of a key. */
export function aiReady(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.AI_ENABLED === "1");
}

let shared: Anthropic | undefined;
export function anthropic(): Anthropic {
  return (shared ??= new Anthropic({ timeout: 90_000, maxRetries: 2 }));
}

/** What to tell the person. Details stay in the server log. */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "The AI key was not accepted. Check it in the .env.local file.";
  if (e instanceof Anthropic.RateLimitError) return "The AI is busy. Try again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "Could not reach the AI. Check the internet connection.";
  return "The AI could not answer that. Nothing was changed. Try again.";
}
