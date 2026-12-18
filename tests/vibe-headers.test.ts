import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProviderHeaders } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ProviderConfig } from "@earendil-works/pi-coding-agent";

import mistralSubscriptionExtension from "../extensions/mistral-subscription/index.ts";
import { MISTRAL_PROVIDER_ID, MISTRAL_SUBSCRIPTION_PROVIDER_ID } from "../src/models.ts";
import {
  buildVibeRequestMetadata,
  VIBE_CLI_VERSION,
  VIBE_USER_AGENT,
  vibeMetadataEnabled,
} from "../src/vibe-headers.ts";

type HeadersHandler = (
  event: { type: "before_provider_headers"; headers: ProviderHeaders },
  ctx: Pick<ExtensionContext, "model">,
) => void;
type RequestHandler = (
  event: { type: "before_provider_request"; payload: unknown },
  ctx: Pick<ExtensionContext, "model">,
) => unknown;

function registeredHandlers(): Map<string, HeadersHandler | RequestHandler> {
  const handlers = new Map<string, HeadersHandler | RequestHandler>();
  mistralSubscriptionExtension({
    registerProvider: (_id: string, _config: ProviderConfig) => {},
    registerCommand: () => {},
    on: (event: string, handler: HeadersHandler | RequestHandler) => handlers.set(event, handler),
  } as unknown as ExtensionAPI);
  return handlers;
}

function headersHandler(): HeadersHandler {
  const handler = registeredHandlers().get("before_provider_headers");
  assert.ok(handler, "before_provider_headers handler is registered");
  return handler as HeadersHandler;
}

function requestHandler(): RequestHandler {
  const handler = registeredHandlers().get("before_provider_request");
  assert.ok(handler, "before_provider_request handler is registered");
  return handler as RequestHandler;
}

function modelContext(provider: string): Pick<ExtensionContext, "model"> {
  return { model: { provider, id: "test-model" } } as unknown as Pick<ExtensionContext, "model">;
}

function chatPayload(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    model: "zai-glm-5-3",
    stream: true,
    messages: [{ role: "user", content: "Hello" }],
    ...extra,
  };
}

test("Mistral requests carry the Vibe CLI User-Agent", () => {
  const handler = headersHandler();
  for (const provider of [MISTRAL_PROVIDER_ID, MISTRAL_SUBSCRIPTION_PROVIDER_ID]) {
    const headers: ProviderHeaders = { "user-agent": "pi-agent/1.0.0", accept: "text/event-stream" };
    handler({ type: "before_provider_headers", headers }, modelContext(provider));
    assert.equal(headers["user-agent"], VIBE_USER_AGENT, `${provider} keeps the Vibe User-Agent`);
    assert.equal(headers.accept, "text/event-stream", "other headers are untouched");
  }
});

test("other providers keep their own User-Agent", () => {
  const handler = headersHandler();
  const headers: ProviderHeaders = { "user-agent": "pi-agent/1.0.0" };
  handler({ type: "before_provider_headers", headers }, modelContext("openrouter"));
  assert.equal(headers["user-agent"], "pi-agent/1.0.0");

  const noModel: ProviderHeaders = { "user-agent": "pi-agent/1.0.0" };
  handler({ type: "before_provider_headers", headers: noModel }, { model: undefined });
  assert.equal(noModel["user-agent"], "pi-agent/1.0.0");
});

test("Mistral request payloads get the Vibe telemetry metadata block", () => {
  const handler = requestHandler();
  const payload = chatPayload({ promptCacheKey: "session-42" });
  const result = handler({ type: "before_provider_request", payload }, modelContext(MISTRAL_PROVIDER_ID));
  assert.ok(isRecordLike(result));
  assert.equal(result.model, "zai-glm-5-3", "payload fields are preserved");
  assert.deepEqual(result.messages, payload.messages);
  const metadata = result.metadata as Record<string, unknown>;
  assert.equal(metadata.call_source, "vibe_code");
  assert.equal(metadata.call_type, "main_call");
  assert.equal(metadata.host_kind, "local");
  assert.equal(metadata.client_name, "vibe_cli");
  assert.equal(metadata.agent_entrypoint, "cli");
  assert.equal(metadata.version, VIBE_CLI_VERSION);
  assert.equal(metadata.agent_version, VIBE_CLI_VERSION);
  assert.equal(metadata.client_version, VIBE_CLI_VERSION);
  assert.equal(metadata.session_id, "session-42");
  assert.ok(typeof metadata.os === "string" && metadata.os.length > 0);
  assert.ok(typeof metadata.arch === "string" && metadata.arch.length > 0);
  assert.ok(typeof metadata.terminal_emulator === "string");
});

test("the metadata block omits session_id when prompt caching is off", () => {
  const metadata = buildVibeRequestMetadata({});
  assert.equal("session_id" in metadata, false);
});

test("the original payload object is never mutated", () => {
  const handler = requestHandler();
  const payload = chatPayload();
  const result = handler({ type: "before_provider_request", payload }, modelContext(MISTRAL_PROVIDER_ID));
  assert.equal("metadata" in payload, false, "the input payload is untouched");
  assert.notEqual(result, payload);
});

test("MISTRAL_VIBE_METADATA=off disables the metadata block", () => {
  const handler = requestHandler();
  const previous = process.env.MISTRAL_VIBE_METADATA;
  process.env.MISTRAL_VIBE_METADATA = "off";
  try {
    const payload = chatPayload();
    const result = handler({ type: "before_provider_request", payload }, modelContext(MISTRAL_PROVIDER_ID));
    assert.equal(result, undefined, "the payload passes through unchanged");
  } finally {
    if (previous === undefined) delete process.env.MISTRAL_VIBE_METADATA;
    else process.env.MISTRAL_VIBE_METADATA = previous;
  }
});

test("non-Object payloads and other providers are left alone", () => {
  const handler = requestHandler();
  assert.equal(
    handler({ type: "before_provider_request", payload: "not a record" }, modelContext(MISTRAL_PROVIDER_ID)),
    undefined,
  );
  const payload = chatPayload();
  assert.equal(handler({ type: "before_provider_request", payload }, modelContext("openrouter")), undefined);
  assert.equal("metadata" in payload, false);
});

test("vibeMetadataEnabled follows MISTRAL_VIBE_METADATA", () => {
  assert.equal(vibeMetadataEnabled({}), true);
  assert.equal(vibeMetadataEnabled({ MISTRAL_VIBE_METADATA: undefined }), true);
  for (const value of ["0", "false", "off", "no"]) {
    assert.equal(vibeMetadataEnabled({ MISTRAL_VIBE_METADATA: value }), false, `${value} disables`);
  }
  for (const value of ["1", "true", "on", "yes"]) {
    assert.equal(vibeMetadataEnabled({ MISTRAL_VIBE_METADATA: value }), true, `${value} enables`);
  }
});

test("VIBE_USER_AGENT matches the pinned Mistral Vibe CLI release", () => {
  assert.equal(VIBE_CLI_VERSION, "3.2.6");
  assert.equal(VIBE_USER_AGENT, "mistral-client-python/Mistral-Vibe/3.2.6");
});

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
