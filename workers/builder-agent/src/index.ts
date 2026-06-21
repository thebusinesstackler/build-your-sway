import express from "express";
import { runAgent } from "./runner.js";

const app = express();
app.use(express.json({ limit: "50mb" }));

const TOKEN = process.env.AGENT_WORKER_TOKEN;
if (!TOKEN) {
  console.error("AGENT_WORKER_TOKEN is required");
  process.exit(1);
}

app.get("/healthz", (_req, res) => res.json({ ok: true }));

app.post("/generate", async (req, res) => {
  const auth = req.headers.authorization || "";
  if (auth !== `Bearer ${TOKEN}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  try {
    const result = await runAgent(req.body || {});
    res.json(result);
  } catch (e) {
    console.error("agent run failed", e);
    res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
  }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => console.log(`Codex orchestrator listening on :${port}`));
