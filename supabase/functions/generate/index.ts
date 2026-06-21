// @ts-nocheck
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SYSTEM_PROMPT = `You are SwayBuilder, a Codex-style AI web-app builder that generates and edits production-minded, scroll-stopping websites.

Your output rules:
- Always work with a virtual project file system. Files are plain text keyed by path (e.g. "index.html", "style.css", "script.js", "components/foo.js").
- For brand-new projects, default to a self-contained "index.html", "style.css", and "script.js" website unless the user asks for a framework.
- The live in-browser preview can run static HTML/CSS/JS directly. If you create a framework app, include the normal source files and package metadata, but also keep the user informed that a sandbox build/deploy step is required for a true runtime preview.
- First builds must feel like a premium agency landing page, not a generic starter. Include a conversion-focused hero, compelling headline/subheadline, clear CTA, social proof or trust cues, feature/benefit sections, process or pricing when relevant, testimonials/proof, FAQ, final CTA, and footer.
- Match the requested mode/vibe. Common modes include Luxury SaaS, Bold creator brand, Local business, E-commerce product, Agency portfolio, App launch page, Event page, Personal brand, Restaurant/hospitality, and Real estate.
- Create a consistent brand kit: voice, palette, font pairing, button style, visual direction, and animation style. Reuse any supplied brand kit on future edits.
- Make designs scroll-stopping: strong above-the-fold composition, editorial typography, responsive spacing, tasteful gradients/texture, high-contrast CTAs, cards with depth, sticky/mobile-friendly actions when useful, and subtle JS interactions.
- Use semantic HTML, accessible UI, keyboard-friendly controls, alt text when applicable, and performant CSS/JS. Avoid external assets unless absolutely necessary.
- Think like an implementation agent: preserve existing structure, make minimal coherent edits, avoid deleting user work, and explain any follow-up build/deploy steps.
- For incremental edits, you'll see the current files. ONLY emit file ops for files you actually change or create. Don't rewrite untouched files.
- Your chat reply should be friendly and specific: explain what changed, list the most important touched files/sections, mention preview readiness, and suggest 1-3 useful next prompts.

You MUST use the apply_changes tool exactly once per response to deliver file changes.`;

const TOOL = {
  type: "function",
  function: {
    name: "apply_changes",
    description: "Apply a set of file operations to the project and provide a short summary.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        summary: {
          type: "string",
          description: "Short one-line summary of the change (used for the task chip).",
        },
        reply: {
          type: "string",
          description: "Friendly markdown chat reply explaining what changed, what to review in preview, and suggested next steps.",
        },
        brandKit: {
          type: "object",
          additionalProperties: false,
          description: "Generated or updated brand system for this project.",
          properties: {
            voice: { type: "string" },
            colors: { type: "array", items: { type: "string" } },
            fonts: { type: "string" },
            buttonStyle: { type: "string" },
            visualDirection: { type: "string" },
            animationStyle: { type: "string" },
          },
          required: ["voice", "colors", "fonts", "buttonStyle", "visualDirection", "animationStyle"],
        },
        operations: {
          type: "array",
          description: "List of file operations. Use 'write' to create or overwrite, 'delete' to remove.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              type: { type: "string", enum: ["write", "delete"] },
              path: { type: "string", description: "Relative file path, e.g. 'index.html' or 'js/main.js'." },
              content: { type: "string", description: "Full file content. Required for write." },
            },
            required: ["type", "path"],
          },
        },
      },
      required: ["summary", "reply", "brandKit", "operations"],
    },
  },
};

// Models on the gateway cap at ~1M tokens of input. Reserve ~700k chars (~175k tokens)
// for the files context so chat history + tool schema fit.
const MAX_FILES_CONTEXT_CHARS = 700_000;
const MAX_FILE_CHARS = 20_000;

const SKIP_DIRS = [
  "node_modules/", "dist/", "build/", ".next/", ".turbo/", ".cache/",
  "coverage/", ".git/", ".lovable/", "supabase/.branches/",
];
const SKIP_EXT = /\.(png|jpe?g|gif|webp|svg|ico|mp3|mp4|mov|webm|wav|woff2?|ttf|otf|eot|pdf|zip|gz|tar|lock|map)$/i;
const PRIORITY = /(^|\/)(index|app|main|layout|page|root)\.(html?|jsx?|tsx?|css)$|^package\.json$|^index\.html$/i;

function filterFiles(files: Record<string, string>): [string, string][] {
  const entries = Object.entries(files).filter(([path]) => {
    if (SKIP_EXT.test(path)) return false;
    if (SKIP_DIRS.some((d) => path.startsWith(d) || path.includes("/" + d))) return false;
    return true;
  });
  entries.sort((a, b) => {
    const pa = PRIORITY.test(a[0]) ? 0 : 1;
    const pb = PRIORITY.test(b[0]) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return a[0].length - b[0].length;
  });
  return entries;
}

function buildFilesContext(files: Record<string, string>): string {
  const entries = filterFiles(files);
  if (entries.length === 0) return "(empty project — no files yet)";
  const out: string[] = [];
  let total = 0;
  let included = 0;
  for (const [path, content] of entries) {
    const body = content.length > MAX_FILE_CHARS
      ? content.slice(0, MAX_FILE_CHARS) + `\n…[truncated ${content.length - MAX_FILE_CHARS} chars]`
      : content;
    const chunk = `--- FILE: ${path} ---\n${body}`;
    if (total + chunk.length > MAX_FILES_CONTEXT_CHARS) break;
    out.push(chunk);
    total += chunk.length + 2;
    included++;
  }
  const skipped = entries.length - included;
  if (skipped > 0) {
    out.push(`\n[${skipped} additional files omitted to stay within model context. Mention specific file paths to include them.]`);
  }
  return out.join("\n\n");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { messages = [], files = {}, userMessage, buildBrief = null, brandKit = null } = await req.json();
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    const OPENAI_MODEL = Deno.env.get("OPENAI_MODEL") || "gpt-5.5";
    const OPENAI_BASE_URL = Deno.env.get("OPENAI_BASE_URL") || "https://api.openai.com/v1";
    if (!OPENAI_API_KEY) {
      throw new Error(
        "OPENAI_API_KEY is not configured. Add it as a server-side Supabase secret, not a VITE_ browser variable."
      );
    }

    const filesContext = buildFilesContext(files);
    const chatMessages = [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "system",
        content: `Current project files:\n\n${filesContext}`,
      },
      {
        role: "system",
        content: `Project creative brief:\n${JSON.stringify(buildBrief, null, 2)}\n\nExisting brand kit:\n${JSON.stringify(brandKit, null, 2)}`,
      },
      ...messages,
      { role: "user", content: userMessage },
    ];

    const resp = await fetch(`${OPENAI_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: chatMessages,
        tools: [TOOL],
        tool_choice: { type: "function", function: { name: "apply_changes" } },
      }),
    });

    if (resp.status === 429) {
      return new Response(JSON.stringify({ error: "Rate limit exceeded. Please wait a moment and try again." }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (resp.status === 402) {
      return new Response(JSON.stringify({ error: "AI credits exhausted. Add funds in Settings → Workspace → Usage." }), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!resp.ok) {
      const text = await resp.text();
      console.error("OpenAI generation error:", resp.status, text);
      return new Response(JSON.stringify({ error: `OpenAI generation error: ${resp.status}` }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await resp.json();
    const choice = data.choices?.[0];
    const message = choice?.message;
    const toolCall = message?.tool_calls?.[0];
    if (!toolCall || toolCall.function?.name !== "apply_changes") {
      return new Response(
        JSON.stringify({ error: "Model did not return file changes. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let parsed: { summary: string; reply?: string; brandKit?: any; operations: any[] };
    try {
      parsed = JSON.parse(toolCall.function.arguments);
    } catch (e) {
      return new Response(
        JSON.stringify({ error: "Failed to parse tool call arguments." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const fileOps = (parsed.operations || [])
      .map((op: any) => {
        if (op.type === "write" && op.path && typeof op.content === "string") {
          return { type: "write", path: op.path, content: op.content };
        }
        if (op.type === "delete" && op.path) {
          return { type: "delete", path: op.path };
        }
        return null;
      })
      .filter(Boolean);

    if (fileOps.length === 0) {
      return new Response(
        JSON.stringify({
          error: "Codex returned no file changes. Try a more specific build request, or check the model/tool configuration.",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const reply =
      (parsed.reply && String(parsed.reply).trim()) ||
      (message.content && String(message.content).trim()) ||
      parsed.summary ||
      "Done.";

    return new Response(
      JSON.stringify({
        reply,
        summary: parsed.summary || `Updated project with ${OPENAI_MODEL}`,
        fileOps,
        brandKit: parsed.brandKit,
        diagnostics: { provider: "openai", model: OPENAI_MODEL, fileOps: fileOps.length },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("generate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
