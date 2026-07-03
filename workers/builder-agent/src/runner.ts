import { randomUUID } from "node:crypto";
import { bash, createComputer, deleteComputer, waitRunning } from "./orgo.js";

type FileMap = Record<string, string>;
type FileOp = { type: "write"; path: string; content: string } | { type: "delete"; path: string };

export interface AgentInput {
  files?: FileMap;
  userMessage?: string;
  buildBrief?: unknown;
  brandKit?: unknown;
  messages?: Array<{ role: string; content: string }>;
  generationMode?: string;
}

export interface AgentResult {
  reply: string;
  summary: string;
  fileOps: FileOp[];
  brandKit?: unknown;
  diagnostics?: Record<string, unknown>;
}

const AGENT_MODEL = process.env.AGENT_MODEL || "gpt-5.5";
const AGENT_REASONING_EFFORT = process.env.AGENT_REASONING_EFFORT || "high";
const RUN_CMD =
  process.env.AGENT_RUN_COMMAND || buildCodexCommand(AGENT_MODEL, AGENT_REASONING_EFFORT);
const AGENT_TIMEOUT_SEC = Number(process.env.AGENT_TIMEOUT_SEC || 480); // 8 min default

export async function runAgent(input: AgentInput): Promise<AgentResult> {
  const files = input.files ?? {};
  const userMessage = (input.userMessage ?? "").trim();
  if (!userMessage) throw new Error("userMessage is required");
  const workspaceId = process.env.ORGO_WORKSPACE_ID;
  if (!workspaceId) throw new Error("ORGO_WORKSPACE_ID is required");

  const reusedId = process.env.ORGO_COMPUTER_ID;
  let computerId = reusedId || "";
  let createdEphemeral = false;
  if (!computerId) {
    const c = await createComputer(workspaceId, { templateRef: process.env.ORGO_TEMPLATE_REF });
    computerId = c.id;
    createdEphemeral = true;
    await waitRunning(computerId);
  }

  const runId = randomUUID().slice(0, 8);
  const wsPath = `/tmp/swaybuilder/${runId}`;

  try {
    // 1. Stage files
    const stage = buildStageScript(wsPath, files, input);
    await bash(computerId, stage, 120);

    // 2. Run agent
    const cmd = `cd ${wsPath} && ${RUN_CMD} "$(cat .swaybuilder/PROMPT.md)" 2>&1 | tail -c 50000`;
    const agentOut = await bash(computerId, cmd, AGENT_TIMEOUT_SEC);

    // 3. Tar back
    const tarCmd = `cd ${wsPath} && tar --exclude=.swaybuilder --exclude=node_modules --exclude=.git -czf - . | base64 -w0`;
    const tarOut = await bash(computerId, tarCmd, 60);
    const fileOps = await diffFromTar(files, (tarOut.stdout || "").trim());

    const reply = (agentOut.stdout || "").trim().slice(-4000) || "Agent run complete.";
    return {
      reply,
      summary: `Codex agent run (${fileOps.length} file ops)`,
      fileOps,
      brandKit: input.brandKit,
      diagnostics: {
        provider: "orgo-orchestrator",
        computerId,
        reused: !!reusedId,
        runId,
        agentModel: AGENT_MODEL,
        reasoningEffort: AGENT_REASONING_EFFORT,
      },
    };
  } finally {
    await bash(computerId, `rm -rf ${wsPath}`, 30).catch(() => {});
    if (createdEphemeral && !reusedId) await deleteComputer(computerId);
  }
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

function buildStageScript(wsPath: string, files: FileMap, ctx: AgentInput): string {
  const lines: string[] = [`set -e`, `mkdir -p ${wsPath}/.swaybuilder`];
  for (const [path, content] of Object.entries(files)) {
    if (path.includes("..")) continue;
    const b64 = Buffer.from(content, "utf-8").toString("base64");
    const safe = path.replace(/'/g, "'\\''");
    lines.push(
      `mkdir -p "${wsPath}/$(dirname '${safe}')" 2>/dev/null || true`,
      `printf '%s' '${b64}' | base64 -d > "${wsPath}/${safe}"`,
    );
  }
  const agentsB64 = Buffer.from(buildAgentsMd(ctx), "utf-8").toString("base64");
  const promptB64 = Buffer.from(ctx.userMessage || "", "utf-8").toString("base64");
  lines.push(
    `printf '%s' '${agentsB64}' | base64 -d > "${wsPath}/AGENTS.md"`,
    `printf '%s' '${promptB64}' | base64 -d > "${wsPath}/.swaybuilder/PROMPT.md"`,
  );
  return lines.join("\n");
}

function buildAgentsMd(ctx: AgentInput): string {
  return `# AGENTS.md

You are SwayBuilder's Codex agent. Modify files in this workspace to implement
the user's request from .swaybuilder/PROMPT.md. Keep changes minimal and
production-quality. Preserve existing styling and structure unless asked.

## Brief
\`\`\`json
${JSON.stringify(ctx.buildBrief ?? {}, null, 2)}
\`\`\`

## Brand kit
\`\`\`json
${JSON.stringify(ctx.brandKit ?? {}, null, 2)}
\`\`\`

## Rules
- Edit files directly. Do not invent build tooling.
- No dependency installs unless the request requires it.
- Output changed files only — do not rewrite untouched files.
`;
}

async function diffFromTar(before: FileMap, tarB64: string): Promise<FileOp[]> {
  if (!tarB64) return [];
  const gz = Buffer.from(tarB64, "base64");
  const zlib = await import("node:zlib");
  const raw: Buffer = await new Promise((resolve, reject) => {
    zlib.gunzip(gz, (err, buf) => (err ? reject(err) : resolve(buf)));
  });
  const after: FileMap = {};
  let off = 0;
  while (off + 512 <= raw.length) {
    const header = raw.subarray(off, off + 512);
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    if (!name) break;
    const sizeStr = header.subarray(124, 136).toString("utf8").replace(/\0.*$/, "").trim();
    const size = parseInt(sizeStr, 8) || 0;
    const typeflag = String.fromCharCode(header[156] || 0x30);
    off += 512;
    if (typeflag === "0" || typeflag === "\0") {
      const clean = name.replace(/^\.\//, "");
      if (clean && !clean.endsWith("/")) {
        after[clean] = raw.subarray(off, off + size).toString("utf8");
      }
    }
    off += Math.ceil(size / 512) * 512;
  }
  const ops: FileOp[] = [];
  for (const [p, c] of Object.entries(after)) {
    if (before[p] !== c) ops.push({ type: "write", path: p, content: c });
  }
  for (const p of Object.keys(before)) {
    if (!(p in after)) ops.push({ type: "delete", path: p });
  }
  return ops;
}
