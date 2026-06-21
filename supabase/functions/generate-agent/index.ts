// @ts-nocheck
// Thin proxy from the SwayBuilder client to an external Codex-agent worker
// (Fly / Railway / Render / Cloud Run). The worker is responsible for:
//   - creating a temp workspace
//   - writing the current project files into it
//   - running Codex SDK / Codex CLI with AGENTS.md
//   - diffing the workspace and returning fileOps in the same shape as
//     the /generate edge function
//
// Required secrets:
//   AGENT_WORKER_URL    – full https URL of the worker's generate endpoint
//   AGENT_WORKER_TOKEN  – shared bearer token; worker must verify it
//
// The request/response contract matches /generate so the client can swap
// modes transparently.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Codex agent runs are long; allow up to 10 minutes.
const AGENT_TIMEOUT_MS = 10 * 60_000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const WORKER_URL = Deno.env.get("AGENT_WORKER_URL");
    const WORKER_TOKEN = Deno.env.get("AGENT_WORKER_TOKEN");
    if (!WORKER_URL || !WORKER_TOKEN) {
      return new Response(
        JSON.stringify({
          error:
            "Agent worker is not configured yet. Set AGENT_WORKER_URL and AGENT_WORKER_TOKEN, then deploy your Codex worker. Falling back to fast mode in the meantime.",
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const payload = await req.json();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AGENT_TIMEOUT_MS);
    let resp: Response;
    try {
      resp = await fetch(WORKER_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${WORKER_TOKEN}`,
        },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        return new Response(
          JSON.stringify({
            error: `Agent run timed out after ${Math.round(AGENT_TIMEOUT_MS / 1000)}s. Try a smaller scope or split the task.`,
          }),
          { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      throw e;
    } finally {
      clearTimeout(timeout);
    }

    const text = await resp.text();
    if (!resp.ok) {
      console.error("Agent worker error:", resp.status, text.slice(0, 500));
      return new Response(
        JSON.stringify({ error: `Agent worker error ${resp.status}: ${text.slice(0, 300)}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Pass through the worker's JSON response unchanged.
    return new Response(text, {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("generate-agent error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
