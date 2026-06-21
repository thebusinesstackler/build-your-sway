// Minimal Orgo REST client. Docs: https://docs.orgo.ai/llms.txt
const BASE = process.env.ORGO_API_BASE_URL || "https://www.orgo.ai/api";

function headers() {
  const key = process.env.ORGO_API_KEY;
  if (!key) throw new Error("ORGO_API_KEY missing");
  return { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

export async function createComputer(workspaceId: string, opts: { templateRef?: string; name?: string } = {}) {
  const body: Record<string, unknown> = {
    workspace_id: workspaceId,
    name: opts.name ?? `swaybuilder-${Date.now()}`,
  };
  if (opts.templateRef) body.template_ref = opts.templateRef;
  const r = await fetch(`${BASE}/computers`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`createComputer ${r.status}: ${await r.text()}`);
  return r.json() as Promise<{ id: string; status: string }>;
}

export async function getComputer(id: string) {
  const r = await fetch(`${BASE}/computers/${id}`, { headers: headers() });
  if (!r.ok) throw new Error(`getComputer ${r.status}`);
  return r.json() as Promise<{ id: string; status: string }>;
}

export async function deleteComputer(id: string) {
  await fetch(`${BASE}/computers/${id}`, { method: "DELETE", headers: headers() }).catch(() => {});
}

export async function waitRunning(id: string, maxMs = 30_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const c = await getComputer(id);
    if (c.status === "running") return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Orgo computer did not reach running state in time");
}

export interface BashResult {
  stdout: string;
  stderr?: string;
  exit_code?: number;
}

export async function bash(id: string, command: string, timeoutSec = 60): Promise<BashResult> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), (timeoutSec + 10) * 1000);
  try {
    const r = await fetch(`${BASE}/computers/${id}/bash`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ command, timeout: timeoutSec }),
      signal: ctrl.signal,
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`bash ${r.status}: ${text.slice(0, 200)}`);
    try {
      return JSON.parse(text);
    } catch {
      return { stdout: text };
    }
  } finally {
    clearTimeout(t);
  }
}
