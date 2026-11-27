import { readFileSync } from "node:fs";
import { arch, platform, release } from "node:os";

import type { ProviderHeaders } from "@earendil-works/pi-ai";

// Mistral attributes each request to a budget by looking at the client that
// made it. The Vibe CLI identifies itself with this User-Agent
// (mistralai/mistral-vibe, `vibe/utils/http.py`, `get_user_agent`) and with a
// telemetry `metadata` block in every chat-completions body
// (`vibe/core/telemetry/build_metadata.py`). Requests without them count
// toward the plan's API monthly usage instead of the Vibe & Studio allowance.
// Keep the version in sync with the shipped CLI (`pyproject.toml`) so
// subscription requests stay attributable to Vibe Code.
export const VIBE_CLI_VERSION = "3.1.5";
export const VIBE_USER_AGENT = `mistral-client-python/Mistral-Vibe/${VIBE_CLI_VERSION}`;

/**
 * Sets the Vibe CLI User-Agent on request headers so Mistral lists the
 * request as Vibe Code usage instead of ordinary API usage.
 *
 * Mutates `headers` in place, like `before_provider_headers` handlers do.
 */
export function applyVibeUserAgent(headers: ProviderHeaders): void {
  headers["user-agent"] = VIBE_USER_AGENT;
}

/** Whether the telemetry metadata block should be sent. Wire parity says yes:
 * vibe sends it unconditionally. But it carries the vibe CLI's client-identity
 * fields (`client_name: "vibe_cli"`), so it can be turned off by setting
 * MISTRAL_VIBE_METADATA to a falsy value — at the cost of a visible wire
 * divergence from every vibe request. */
export function vibeMetadataEnabled(env: Record<string, string | undefined>): boolean {
  const raw = env.MISTRAL_VIBE_METADATA?.trim().toLowerCase();
  if (raw !== undefined && raw !== "") {
    return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
  }
  return true;
}

export type TerminalEmulator = string;

/** Port of vibe's Rust terminal_detect, best-effort like vibe's own fallback:
 * `TerminalEmulator.UNKNOWN` is serialized in the metadata block. */
export function detectTerminalEmulator(env: Record<string, string | undefined>): TerminalEmulator {
  if (env.WT_SESSION || env.WT_PROFILE_ID) return "windows_terminal";
  if (env.WEZTERM_PANE) return "wezterm";
  if (env.GHOSTTY_RESOURCES_DIR || env.TERM_PROGRAM === "ghostty") return "ghostty";
  if (env.KITTY_WINDOW_ID) return "kitty";
  if (env.ALACRITTY_SOCKET || env.ALACRITTY_LOG || env.TERM_PROGRAM === "alacritty") return "alacritty";
  if (env.TERMINAL_EMULATOR === "Apple_Terminal") return "apple_terminal";
  switch (env.TERM_PROGRAM) {
    case "vscode":
      return (env.TERM_PROGRAM_VERSION ?? "").toLowerCase().includes("insider") ? "vscode_insiders" : "vscode";
    case "iTerm.app":
    case "iterm2":
      return "iterm2";
    case "WezTerm":
      return "wezterm";
    case "Hyper":
      return "hyper";
    case "Cursor":
      return "cursor";
    case "mintty":
      return "mintty";
    case "tmux":
      return "tmux";
    case "screen":
      return "screen";
    case "kitty":
      return "kitty";
    default:
      return "unknown";
  }
}

function platformId(): string {
  switch (platform()) {
    case "win32":
      return "windows";
    case "darwin":
      return "darwin";
    case "freebsd":
    case "openbsd":
    case "netbsd":
      return platform();
    default:
      return platform();
  }
}

/** `platform.machine().lower()` in Python: x86_64 and aarch64 on Linux,
 * arm64 on macOS. Node reports x64/arm64. */
function architectureId(): string {
  if (arch() === "x64") return "x86_64";
  if (arch() === "arm64") return platform() === "linux" ? "aarch64" : "arm64";
  return arch();
}

let cachedOsVersion: string | undefined | null = null;

/** `vibe.utils.platform.get_platform_version`: VERSION_ID (or VERSION) from
 * /etc/os-release on Linux, the kernel release elsewhere. None-valued fields
 * are omitted from the metadata block. */
function osVersion(): string | undefined {
  if (cachedOsVersion !== null) return cachedOsVersion;
  let version: string | undefined;
  if (platform() === "linux") {
    try {
      const osRelease = readFileSync("/etc/os-release", "utf8");
      const fields = new Map<string, string>();
      for (const line of osRelease.split("\n")) {
        const [key, ...rest] = line.split("=");
        if (rest.length > 0) fields.set(key, rest.join("=").replace(/^["']|["']$/g, ""));
      }
      version = fields.get("VERSION_ID") ?? fields.get("VERSION") ?? release();
    } catch {
      version = release();
    }
  } else {
    version = release() || undefined;
  }
  cachedOsVersion = version || undefined;
  return cachedOsVersion;
}

export interface VibeRequestMetadataInput {
  /** The session id vibe also uses for the `x-affinity` header. Pi exposes it
   * as the request's prompt-cache key; omitted when prompt caching is off. */
  sessionId?: string;
  terminalEmulator?: TerminalEmulator;
}

/**
 * The telemetry `metadata` block the Vibe CLI puts in every chat-completions
 * body (`build_request_metadata` + `TelemetryRequestMetadata`, CLI launch
 * context: `agent_entrypoint: "cli"`, `client_name: "vibe_cli"`,
 * `call_source: "vibe_code"`, `host_kind: "local"`). None-valued fields are
 * omitted, mirroring vibe's `model_dump(exclude_none=True)`.
 */
export function buildVibeRequestMetadata(input: VibeRequestMetadataInput = {}): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    os: platformId(),
    arch: architectureId(),
    version: VIBE_CLI_VERSION,
    call_type: "main_call",
    call_source: "vibe_code",
    host_kind: "local",
    agent_entrypoint: "cli",
    agent_version: VIBE_CLI_VERSION,
    client_name: "vibe_cli",
    client_version: VIBE_CLI_VERSION,
  };
  const version = osVersion();
  if (version) metadata.os_version = version;
  if (input.sessionId) metadata.session_id = input.sessionId;
  metadata.terminal_emulator = input.terminalEmulator ?? "unknown";
  return metadata;
}
