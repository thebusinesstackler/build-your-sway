# SwayBuilder Codex Orchestrator

A small Node service that bridges SwayBuilder's `/generate-agent` edge
function and an Orgo cloud computer running Codex (or Claude Code).

## Flow

1. SwayBuilder edge function POSTs to this service at `/generate`
   with `{ messages, files, userMessage, buildBrief, brandKit, generationMode }`
   and `Authorization: Bearer $AGENT_WORKER_TOKEN`.
2. This service:
   - Verifies the bearer token.
   - Ensures an Orgo computer is running (reuses `ORGO_COMPUTER_ID` if
     provided, otherwise creates an ephemeral one).
   - Stages the project files into `/tmp/swaybuilder/<runId>/` on the
     computer via `/bash`.
   - Writes `AGENTS.md` + `.swaybuilder/PROMPT.md`.
   - Runs the configured agent command (default: `codex exec --quiet --model gpt-5.5 -c model_reasoning_effort=high`).
   - Tars the workspace back, diffs against the input files, returns
     `fileOps`.

Response shape matches `/generate`:
```json
{ "reply": "...", "summary": "...", "fileOps": [...], "brandKit": {...} }
```

## Deploy

Any Node 20+ host works (Fly, Railway, Render, Cloud Run, plain VM).

```bash
cd workers/builder-agent
cp .env.example .env  # fill in values
npm install
npm run start         # http://localhost:8080
```

### Environment

| Var | Required | Notes |
| --- | --- | --- |
| `AGENT_WORKER_TOKEN` | yes | Shared secret with SwayBuilder edge fn |
| `ORGO_API_KEY`       | yes | From https://www.orgo.ai/start |
| `ORGO_WORKSPACE_ID`  | yes | Create via `POST /workspaces` |
| `ORGO_COMPUTER_ID`   | no  | Reuse a persistent computer (skips boot) |
| `ORGO_TEMPLATE_REF`  | no  | e.g. `system/claude-code@1.0.0` |
| `AGENT_MODEL`        | no  | Codex model to use when `AGENT_RUN_COMMAND` is not set. Default `gpt-5.5` |
| `AI_MODEL`           | no  | Fast-mode primary WaveSpeed/OpenAI-compatible model. Default `anthropic/claude-fable-5`; use a comma-separated list for custom routing. |
| `AI_FALLBACK_MODEL`  | no  | Fast-mode fallback model(s). Default `zai/glm-5.2`. |
| `AI_BASE_URL`        | no  | Fast-mode OpenAI-compatible gateway. Default `https://llm.wavespeed.ai/v1`. |
| `AGENT_REASONING_EFFORT` | no | Codex reasoning effort to use when `AGENT_RUN_COMMAND` is not set. Default `high` |
| `AGENT_RUN_COMMAND`  | no  | Overrides the full agent command. Leave unset for Codex GPT-5.5 with high reasoning; use `claude -p` for Claude Code |
| `PORT`               | no  | Default 8080 |

### Wire it back

In Lovable Cloud secrets, set:
- `AGENT_WORKER_URL` = `https://your-orchestrator.example.com/generate` (or just the worker origin; the edge function appends `/generate` when no path is provided)
- `AGENT_WORKER_TOKEN` = same value as the worker's

Then flip the SwayBuilder composer toggle to **Agent**.

## Notes

- The orchestrator is the right home for: long Codex runs, retries,
  build/test loops, screenshots, multi-step plans. Add them in `runner.ts`.
- The edge function has a direct-Orgo fallback for short tasks — use it
  for prototyping if you don't want to deploy the orchestrator yet.
