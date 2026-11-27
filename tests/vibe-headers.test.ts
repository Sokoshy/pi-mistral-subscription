import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProviderHeaders } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ProviderConfig } from "@earendil-works/pi-coding-agent";

import mistralSubscriptionExtension from "../extensions/mistral-subscription/index.ts";
import { MISTRAL_PROVIDER_ID, MISTRAL_SUBSCRIPTION_PROVIDER_ID } from "../src/models.ts";
import { VIBE_USER_AGENT } from "../src/vibe-headers.ts";

type HeadersHandler = (
  event: { type: "before_provider_headers"; headers: ProviderHeaders },
  ctx: Pick<ExtensionContext, "model">,
) => void;

function registeredHandlers(): Map<string, HeadersHandler> {
  const handlers = new Map<string, HeadersHandler>();
  mistralSubscriptionExtension({
    registerProvider: (_id: string, _config: ProviderConfig) => {},
    registerCommand: () => {},
    on: (event: string, handler: HeadersHandler) => handlers.set(event, handler),
  } as unknown as ExtensionAPI);
  return handlers;
}

function modelContext(provider: string): Pick<ExtensionContext, "model"> {
  return { model: { provider, id: "test-model" } } as unknown as Pick<ExtensionContext, "model">;
}

test("the extension registers a before_provider_headers handler", () => {
  assert.ok(registeredHandlers().has("before_provider_headers"));
});

test("Mistral requests carry the Vibe CLI User-Agent", () => {
  const handler = registeredHandlers().get("before_provider_headers");
  assert.ok(handler);
  for (const provider of [MISTRAL_PROVIDER_ID, MISTRAL_SUBSCRIPTION_PROVIDER_ID]) {
    const headers: ProviderHeaders = {
      "user-agent": "pi-agent/1.0.0",
      accept: "text/event-stream",
    };
    handler({ type: "before_provider_headers", headers }, modelContext(provider));
    assert.equal(headers["user-agent"], VIBE_USER_AGENT, `${provider} keeps the Vibe User-Agent`);
    assert.equal(headers.accept, "text/event-stream", "other headers are untouched");
  }
});

test("the Vibe User-Agent replaces a default one and applies when none is set", () => {
  const handler = registeredHandlers().get("before_provider_headers");
  assert.ok(handler);
  const withDefault: ProviderHeaders = { "user-agent": "pi-agent/1.0.0" };
  handler({ type: "before_provider_headers", headers: withDefault }, modelContext(MISTRAL_PROVIDER_ID));
  assert.equal(withDefault["user-agent"], VIBE_USER_AGENT);

  const withoutDefault: ProviderHeaders = {};
  handler({ type: "before_provider_headers", headers: withoutDefault }, modelContext(MISTRAL_PROVIDER_ID));
  assert.equal(withoutDefault["user-agent"], VIBE_USER_AGENT);
});

test("other providers keep their own User-Agent", () => {
  const handler = registeredHandlers().get("before_provider_headers");
  assert.ok(handler);
  const headers: ProviderHeaders = { "user-agent": "pi-agent/1.0.0" };
  handler({ type: "before_provider_headers", headers }, modelContext("openrouter"));
  assert.equal(headers["user-agent"], "pi-agent/1.0.0");

  const noModel: ProviderHeaders = { "user-agent": "pi-agent/1.0.0" };
  handler({ type: "before_provider_headers", headers: noModel }, { model: undefined });
  assert.equal(noModel["user-agent"], "pi-agent/1.0.0");
});

test("VIBE_USER_AGENT matches the Mistral Vibe CLI format", () => {
  assert.match(VIBE_USER_AGENT, /^mistral-client-python\/Mistral-Vibe\/\d+\.\d+\.\d+$/);
});
