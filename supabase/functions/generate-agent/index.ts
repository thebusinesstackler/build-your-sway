// @ts-nocheck
// Codex-agent generation endpoint.
//
// Two execution paths, picked at request time:
//   1. PROXY MODE   – if AGENT_WORKER_URL + AGENT_WORKER_TOKEN are set, forward
//      the request to the external orchestrator (see workers/builder-agent/).
//      Best for long Codex runs (multi-minute, build + repair loops).
//   2. DIRECT MODE  – if only ORGO_API_KEY (+ ORGO_WORKSPACE_ID) are set,
//      drive an Orgo computer directly from this edge function. Limited by
//      the edge function wall-clock timeout (~150s). Best for quick runs.
//
// Both modes return the same JSON envelope as /generate so the client
// can swap modes transparently:
//   { reply, summary, fileOps, brandKit?, diagnostics? }

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const PROXY_TIMEOUT_MS = 10 * 60_000; // 10 min for external orchestrator
const ORGO_BASE = "https://www.orgo.ai/api";
const DIRECT_TIMEOUT_MS = 140_000; // stay under edge wall clock
const DEFAULT_AGENT_MODEL = Deno.env.get("AGENT_MODEL") ?? "gpt-5.5";
const DEFAULT_AGENT_REASONING_EFFORT =
  Deno.env.get("AGENT_REASONING_EFFORT") ?? "high";
const DEFAULT_AGENT_CMD =
  Deno.env.get("AGENT_RUN_COMMAND") ??
  buildCodexCommand(DEFAULT_AGENT_MODEL, DEFAULT_AGENT_REASONING_EFFORT);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const payload = await req.json();

    const WORKER_URL = Deno.env.get("AGENT_WORKER_URL");
    const WORKER_TOKEN = Deno.env.get("AGENT_WORKER_TOKEN");
    if (WORKER_URL && WORKER_TOKEN) {
      return await runProxy(WORKER_URL, WORKER_TOKEN, payload);
    }

    const ORGO_API_KEY = Deno.env.get("ORGO_API_KEY");
    const ORGO_WORKSPACE_ID = Deno.env.get("ORGO_WORKSPACE_ID");
    if (ORGO_API_KEY && ORGO_WORKSPACE_ID) {
      return await runDirectOrgo(ORGO_API_KEY, ORGO_WORKSPACE_ID, payload);
    }

    return json(
      {
        error:
          "Agent mode is not configured. Set AGENT_WORKER_URL + AGENT_WORKER_TOKEN (orchestrator), or ORGO_API_KEY + ORGO_WORKSPACE_ID (direct fallback).",
      },
      503,
    );
  } catch (e) {
    console.error("generate-agent error:", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---------- Proxy mode ----------

async function runProxy(url: string, token: string, payload: unknown): Promise<Response> {
  const endpoint = normalizeWorkerUrl(url);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return json(
        {
          error: `Agent run timed out after ${Math.round(PROXY_TIMEOUT_MS / 60_000)} min. Try a smaller scope.`,
        },
        504,
      );
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
  const text = await resp.text();
  if (!resp.ok) {
    const message = summarizeOrchestratorError(resp, text);
    console.error("Orchestrator error:", resp.status, message);
    return json({ error: message }, 502);
  }
  return new Response(text, { headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function normalizeWorkerUrl(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, "");
  if (!path || path === "") {
    u.pathname = "/generate";
  } else if (!path.endsWith("/generate")) {
    u.pathname = `${path}/generate`;
  }
  return u.toString();
}

function summarizeOrchestratorError(resp: Response, text: string): string {
  const contentType = resp.headers.get("content-type") ?? "";
  if (contentType.includes("text/html")) {
    const hint =
      "AGENT_WORKER_URL is returning a web page instead of the JSON orchestrator API. " +
      "Point it at the deployed builder-agent service /generate endpoint, not the SwayBuilder/Lovable preview URL.";
    if (resp.status === 404) return `Orchestrator 404: ${hint}`;
    return `Orchestrator ${resp.status}: ${hint}`;
  }
  return `Orchestrator ${resp.status}: ${text.slice(0, 300)}`;
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function buildCodexCommand(model: string, reasoningEffort: string): string {
  return [
    "codex exec --quiet",
    "--model",
    shQuote(model),
    "-c",
    shQuote(`model_reasoning_effort=${reasoningEffort}`),
  ].join(" ");
}

// ---------- Direct Orgo mode ----------
// Minimal Codex-on-Orgo runner. Drives a persistent computer via REST.
// If ORGO_COMPUTER_ID is set, reuses it (avoids boot); else creates ephemeral.

async function runDirectOrgo(apiKey: string, workspaceId: string, payload: any): Promise<Response> {
  const { files = {}, userMessage = "", buildBrief = null, brandKit = null } = payload || {};
  const started = Date.now();
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  const reusedId = Deno.env.get("ORGO_COMPUTER_ID");
  let computerId = reusedId ?? "";
  let createdEphemeral = false;

  // 1. Ensure computer
  if (!computerId) {
    const tplRef = Deno.env.get("ORGO_TEMPLATE_REF") ?? undefined;
    const body: Record<string, unknown> = {
      workspace_id: workspaceId,
      name: `swaybuilder-${Date.now()}`,
    };
    if (tplRef) body.template_ref = tplRef;
    const r = await fetch(`${ORGO_BASE}/computers`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!r.ok) return json({ error: `Orgo create failed: ${r.status} ${await r.text()}` }, 502);
    const c = await r.json();
    computerId = c.id ?? c.computer_id;
    createdEphemeral = true;
    // wait briefly for running state
    await waitRunning(computerId, headers);
  }

  // 2. Stage workspace + AGENTS.md + prompt via base64 heredoc
  const runId = crypto.randomUUID().slice(0, 8);
  const wsPath = `/tmp/swaybuilder/${runId}`;
  const stageScript = buildStageScript(wsPath, files, {
    userMessage,
    buildBrief,
    brandKit,
  });
  const stageRes = await bash(computerId, headers, stageScript, 60);
  if (!stageRes.ok) return json({ error: `Stage failed: ${stageRes.error}` }, 500);

  // 3. Run agent (Codex / Claude Code / configurable)
  const agentCmd = DEFAULT_AGENT_CMD;
  const runCmd = `cd ${wsPath} && ${agentCmd} "$(cat .swaybuilder/PROMPT.md)" 2>&1 | tail -c 20000`;
  const remaining = Math.max(20, Math.floor((DIRECT_TIMEOUT_MS - (Date.now() - started)) / 1000) - 20);
  const agentRes = await bash(computerId, headers, runCmd, remaining);

  // 4. Tar workspace back (excluding metadata) and diff
  const tarCmd = `cd ${wsPath} && tar --exclude=.swaybuilder --exclude=node_modules --exclude=.git -czf - . | base64 -w0`;
  const tarRes = await bash(computerId, headers, tarCmd, 30);
  if (!tarRes.ok) return json({ error: `Read-back failed: ${tarRes.error}` }, 500);

  // Decode tar in this runtime
  const fileOps = await diffFromTar(files, tarRes.stdout.trim());

  // 5. Cleanup
  await bash(computerId, headers, `rm -rf ${wsPath}`, 15).catch(() => {});
  if (createdEphemeral && !reusedId) {
    await fetch(`${ORGO_BASE}/computers/${computerId}`, { method: "DELETE", headers }).catch(() => {});
  }

  const reply = agentRes.stdout?.trim()?.slice(-2000) || "Agent run complete.";
  return json({
    reply,
    summary: `Codex agent run (${fileOps.length} file ops)`,
    fileOps,
    brandKit,
    diagnostics: {
      provider: "orgo-direct",
      computerId,
      mode: "direct",
      runId,
      agentModel: DEFAULT_AGENT_MODEL,
      reasoningEffort: DEFAULT_AGENT_REASONING_EFFORT,
    },
  });
}

async function bash(
  computerId: string,
  headers: Record<string, string>,
  command: string,
  timeoutSec: number,
): Promise<{ ok: boolean; stdout: string; stderr?: string; error?: string }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), (timeoutSec + 5) * 1000);
  try {
    const r = await fetch(`${ORGO_BASE}/computers/${computerId}/bash`, {
      method: "POST",
      headers,
      body: JSON.stringify({ command, timeout: timeoutSec }),
      signal: ctrl.signal,
    });
    const text = await r.text();
    if (!r.ok) return { ok: false, stdout: "", error: `${r.status} ${text.slice(0, 200)}` };
    try {
      const j = JSON.parse(text);
      return { ok: true, stdout: j.stdout ?? j.output ?? "", stderr: j.stderr };
    } catch {
      return { ok: true, stdout: text };
    }
  } catch (e) {
    return { ok: false, stdout: "", error: e instanceof Error ? e.message : "bash failed" };
  } finally {
    clearTimeout(t);
  }
}

async function waitRunning(id: string, headers: Record<string, string>) {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${ORGO_BASE}/computers/${id}`, { headers });
    if (r.ok) {
      const c = await r.json();
      if (c.status === "running") return;
    }
    await new Promise((res) => setTimeout(res, 500));
  }
}

function buildStageScript(
  wsPath: string,
  files: Record<string, string>,
  ctx: { userMessage: string; buildBrief: unknown; brandKit: unknown },
): string {
  const lines: string[] = [`set -e`, `mkdir -p ${wsPath}/.swaybuilder`];
  for (const [path, content] of Object.entries(files)) {
    if (path.includes("..")) continue;
    const safe = path.replace(/'/g, "'\\''");
    const b64 = btoa(unescape(encodeURIComponent(content)));
    lines.push(
      `mkdir -p "${wsPath}/$(dirname '${safe}')" 2>/dev/null || true`,
      `printf '%s' '${b64}' | base64 -d > "${wsPath}/${safe}"`,
    );
  }
  const agentsMd = btoa(
    unescape(encodeURIComponent(buildAgentsMd(ctx.buildBrief, ctx.brandKit))),
  );
  const prompt = btoa(unescape(encodeURIComponent(ctx.userMessage)));
  lines.push(
    `printf '%s' '${agentsMd}' | base64 -d > "${wsPath}/AGENTS.md"`,
    `printf '%s' '${prompt}' | base64 -d > "${wsPath}/.swaybuilder/PROMPT.md"`,
  );
  return lines.join("\n");
}

function buildAgentsMd(brief: unknown, brand: unknown): string {
  return `# AGENTS.md

You are SwayBuilder's Codex agent. Modify files in this workspace to implement
the user's request from .swaybuilder/PROMPT.md. Keep changes minimal and
production-quality. Preserve existing styling and structure unless asked.

## Brief
\`\`\`json
${JSON.stringify(brief ?? {}, null, 2)}
\`\`\`

## Brand kit
\`\`\`json
${JSON.stringify(brand ?? {}, null, 2)}
\`\`\`

## Rules
- Edit files directly. Do not invent build tooling.
- No dependency installs unless the request requires it.
- Keep output to changed files only.
`;
}

async function diffFromTar(
  before: Record<string, string>,
  tarB64: string,
): Promise<Array<{ type: "write" | "delete"; path: string; content?: string }>> {
  if (!tarB64) return [];
  // Decode tar.gz via gunzip + parse minimal USTAR format.
  let bin: Uint8Array;
  try {
    bin = Uint8Array.from(atob(tarB64), (c) => c.charCodeAt(0));
  } catch {
    return [];
  }
  let raw: Uint8Array;
  try {
    const ds = new DecompressionStream("gzip");
    const stream = new Response(new Blob([bin]).stream().pipeThrough(ds));
    raw = new Uint8Array(await stream.arrayBuffer());
  } catch (e) {
    console.error("gunzip failed", e);
    return [];
  }
  const after: Record<string, string> = {};
  const dec = new TextDecoder();
  for (let off = 0; off + 512 <= raw.length; ) {
    const header = raw.subarray(off, off + 512);
    const name = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, "");
    if (!name) break;
    const sizeStr = dec.decode(header.subarray(124, 136)).replace(/\0.*$/, "").trim();
    const size = parseInt(sizeStr, 8) || 0;
    const typeflag = String.fromCharCode(header[156] || 0x30);
    off += 512;
    if (typeflag === "0" || typeflag === "\0") {
      const content = dec.decode(raw.subarray(off, off + size));
      const clean = name.replace(/^\.\//, "");
      if (clean && !clean.endsWith("/")) after[clean] = content;
    }
    off += Math.ceil(size / 512) * 512;
  }
  const ops: Array<{ type: "write" | "delete"; path: string; content?: string }> = [];
  for (const [p, c] of Object.entries(after)) {
    if (before[p] !== c) ops.push({ type: "write", path: p, content: c });
  }
  for (const p of Object.keys(before)) {
    if (!(p in after)) ops.push({ type: "delete", path: p });
  }
  return ops;
}
