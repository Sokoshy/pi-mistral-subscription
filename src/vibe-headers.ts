import type { ProviderHeaders } from "@earendil-works/pi-ai";

// Mistral attributes each request to a budget by looking at the client that
// made it. The Vibe CLI identifies itself with this User-Agent
// (mistralai/mistral-vibe, `vibe/utils/http.py`, `get_user_agent`), and
// requests without it count toward the plan's API monthly usage instead of
// the Vibe & Studio allowance. Keep the version in sync with the shipped CLI
// (`pyproject.toml`) so subscription requests stay attributable to Vibe Code.
export const VIBE_USER_AGENT = "mistral-client-python/Mistral-Vibe/3.1.5";

/**
 * Sets the Vibe CLI User-Agent on request headers so Mistral lists the
 * request as Vibe Code usage instead of ordinary API usage.
 *
 * Mutates `headers` in place, like `before_provider_headers` handlers do.
 */
export function applyVibeUserAgent(headers: ProviderHeaders): void {
  headers["user-agent"] = VIBE_USER_AGENT;
}
