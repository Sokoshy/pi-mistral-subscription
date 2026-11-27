import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { mistralOAuth } from "../../src/mistral-oauth.ts";
import { subscriptionModels } from "../../src/mistral-overlay.ts";
import {
  MISTRAL_API_ID,
  MISTRAL_BASE_URL,
  MISTRAL_PROVIDER_ID,
  MISTRAL_SUBSCRIPTION_PROVIDER_ID,
  MODELS,
} from "../../src/models.ts";
import { isRecord } from "../../src/type-guards.ts";
import {
  applyVibeUserAgent,
  buildVibeRequestMetadata,
  detectTerminalEmulator,
  vibeMetadataEnabled,
} from "../../src/vibe-headers.ts";

function warnIfDeprecated(model: ExtensionContext["model"], ctx: ExtensionContext) {
  if (model?.provider !== MISTRAL_SUBSCRIPTION_PROVIDER_ID) return;
  const replacement = model.id === "devstral-small-latest" ? "devstral-latest" : model.id;
  ctx.ui.notify(
    `${MISTRAL_SUBSCRIPTION_PROVIDER_ID} is deprecated. Run /login, sign in to Mistral, and use mistral/${replacement}.`,
    "warning",
  );
}

export default function mistralSubscriptionExtension(pi: ExtensionAPI) {
  pi.registerProvider(MISTRAL_PROVIDER_ID, { oauth: { ...mistralOAuth, modifyModels: subscriptionModels } });

  // Without this provider, existing settings and sessions silently fall back to
  // another provider or model. It keeps them working until they move to `mistral`.
  pi.registerProvider(MISTRAL_SUBSCRIPTION_PROVIDER_ID, {
    name: "Mistral subscription (deprecated)",
    baseUrl: MISTRAL_BASE_URL,
    api: MISTRAL_API_ID,
    authHeader: true,
    models: [...MODELS],
    oauth: { ...mistralOAuth, name: "Mistral subscription (deprecated)" },
  });

  // Mistral bills subscription requests against the plan's Vibe & Studio
  // allowance only when they look like Vibe Code traffic. Pi is a third-party
  // harness, so its default User-Agent gets the request listed as ordinary
  // API usage. Send the Vibe CLI's User-Agent, and the telemetry metadata
  // block the CLI puts in every chat-completions body, to keep the
  // subscription budget.
  pi.on("before_provider_headers", (event, ctx) => {
    const provider = ctx.model?.provider;
    if (provider !== MISTRAL_PROVIDER_ID && provider !== MISTRAL_SUBSCRIPTION_PROVIDER_ID) return;
    applyVibeUserAgent(event.headers);
  });

  pi.on("before_provider_request", (event, ctx) => {
    const provider = ctx.model?.provider;
    if (provider !== MISTRAL_PROVIDER_ID && provider !== MISTRAL_SUBSCRIPTION_PROVIDER_ID) return;
    if (!vibeMetadataEnabled(process.env)) return;
    if (!isRecord(event.payload)) return;
    // Pi exposes the session id as the prompt-cache key; the header pipeline
    // turns it into the same x-affinity value the Vibe CLI sends.
    const promptCacheKey = event.payload.promptCacheKey;
    const sessionId = typeof promptCacheKey === "string" ? promptCacheKey : undefined;
    return {
      ...event.payload,
      metadata: buildVibeRequestMetadata({
        sessionId,
        terminalEmulator: detectTerminalEmulator(process.env),
      }),
    };
  });

  pi.on("session_start", (_event, ctx) => {
    warnIfDeprecated(ctx.model, ctx);
  });
  pi.on("model_select", (event, ctx) => {
    warnIfDeprecated(event.model, ctx);
  });

  pi.registerCommand("mistral-subscription-status", {
    description: "Show how the Mistral subscription sign-in is wired into Pi",
    handler: async (_args, ctx) => {
      ctx.ui.notify(
        `${MISTRAL_PROVIDER_ID} accepts Mistral AI Studio browser sign-in through /login and uses Pi's built-in models and streaming.`,
        "info",
      );
    },
  });
}
