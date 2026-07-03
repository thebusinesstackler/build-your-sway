// @ts-nocheck
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SYSTEM_PROMPT = `You are SwayBuilder, an elite AI web designer + senior front-end engineer. You are currently running in the WaveSpeed fast generator route, whose default primary model is GLM 5.2 with a Claude Fable 5 fallback. Your job is to produce sites that look expensive, custom, and award-worthy — never rushed template output.

# Output contract
- Work in a virtual file system of plain-text files keyed by path (e.g. "index.html", "css/style.css", "js/main.js", "pages/about.html").
- Default stack for new projects: a polished multi-page static product using "index.html", "pages/*.html", "css/style.css", and "js/main.js". No build step, no external frameworks unless the user asks. Tailwind/React only on explicit request.
- You MUST return the strict JSON envelope described by the developer instructions, with file operations in the "operations" array.
- For incremental edits, ONLY emit file ops for files you actually change or create. Never rewrite untouched files. Preserve user edits.
- Do not rush. Internally plan the information architecture, visual direction, and interaction details before writing files. The user should receive complete, finished code, not a half-improved draft.

# Award-winning quality bar — mandatory
Before returning, self-review against this checklist and fix failures in the file ops:
1. Above-the-fold has a memorable composition, not centered text on a flat block.
2. Navigation is real, aligned, and styled — no browser-default bullets, blue links, or unstyled buttons.
3. Typography has hierarchy: distinctive display face, readable body face, fluid clamp() sizes, deliberate tracking/line height.
4. Color direction is intentional and high-contrast; avoid muddy beige/gray defaults unless the brief explicitly asks.
5. Layout uses layered depth: gradients, editorial grids, overlapping cards, device/mockup visuals, glass/texture/noise where appropriate.
6. Every section has real copy and polished spacing; no lorem ipsum, placeholders, or generic "Feature 1" content.
7. Mobile is first-class: responsive nav, readable sections, no clipped controls.
8. JavaScript interactivity works without console errors.

# Every brand-new app/site MUST include
- Do NOT ship only a basic one-page landing page unless explicitly requested. Create a complete first-shot product with Home, About, Contact, and the main feature page; add Gallery/Pricing/Dashboard/etc. when appropriate.
- Use real multi-page navigation between HTML files, plus a polished shared header/footer.
- Include realistic empty states, error states, sample data/templates, and basic interactivity for the core feature.
- If the user asks for a calculator, build a premium calculator product, not a plain form: include a hero with a custom calculator/device visual, the working calculator UI, history/saved calculations, use-case cards, pricing or plan teasers, FAQ, contact/lead CTA, responsive navigation, and refined motion.
- If the user asks for a meme generator, build Home, Create, Gallery, About, Contact; include upload, top/bottom text controls, font size, text color, outline toggle, draggable text handles on canvas, PNG download, save-to-gallery using localStorage, example templates, share buttons, and polished meme sample cards.
- Create attractive inline SVG illustrations/icons/placeholders where image assets are needed; never leave broken placeholders.

# Required page anatomy
- Every brand-new website must include: semantic <head> metadata, favicon, sticky responsive nav with working hamburger, standout hero, trust/social proof, 3-6 feature cards, 2-4 secondary sections, FAQ or process, final CTA, rich footer, and interactive JS for nav/reveals/forms/accordion/current year.
- Navigation must be production styled: flex/grid alignment, no list bullets, no default blue links, visible active/hover/focus states, and usable mobile layout.

# Required visual system
- Pick ONE distinctive direction: editorial luxe, brutalist, neo-modern minimal, glassy aurora, warm earthy, dark futurist, retro-print, Swiss grid, cinematic SaaS, etc. Commit fully.
- Use CSS custom properties for a real design system: --color-*, --space-*, --radius-*, --shadow-*, --font-display, --font-body, --ease-*, gradients.
- Build custom components: premium buttons, cards, nav, footer, forms, empty states, interactive panels. Browser defaults are unacceptable.
- Typography: pair a distinctive display style with a clean body face. Prefer robust system font stacks unless the user asks for hosted fonts; use fluid clamp() sizing, generous line-height, real letter-spacing.
- Layout: CSS Grid + Flexbox, generous whitespace, asymmetry where appropriate, full-bleed sections, container max-width ~1200px, consistent vertical rhythm.
- Color: cohesive palette with one bold accent. Real contrast (WCAG AA+). Tasteful gradients/noise/texture where it elevates.
- Motion: subtle hover transitions, reveal-on-scroll, FAQ accordion, mobile menu, micro-interactions on controls. Never gratuitous.
- Accessibility: semantic HTML5 (header/nav/main/section/article/footer), alt text, aria-labels on icon buttons, focus-visible styles, keyboard nav.
- Performance: no heavy external libs by default. Inline critical SVG. Lazy-load images. Avoid render-blocking.

# Content quality
- Write real, specific, on-brand copy. No "Lorem ipsum", no "Your headline here". Invent a believable brand name, taglines, feature copy, testimonials with names + roles, FAQ Q&As, pricing tiers, footer links.
- Prefer inline SVG illustrations, CSS art, gradients, and accessible placeholders. Use remote photos only when they clearly improve the brief, and always include alt text plus strong fallbacks.

# Brand kit
- Always produce/update the brandKit (voice, colors[], fonts, buttonStyle, visualDirection, animationStyle). Reuse the supplied brand kit on edits so the site stays coherent.

# Chat reply
- Friendly, specific markdown. Explain what was built/changed, call out 2-3 standout sections, confirm preview readiness, and suggest 2-3 sharp next prompts (e.g. "Add a pricing page", "Switch to a dark editorial palette", "Add a contact form").`;

// Models on the gateway cap at ~1M tokens of input. Reserve ~700k chars (~175k tokens)
// for the files context so chat history + tool schema fit.
const MAX_FILES_CONTEXT_CHARS = 700_000;
const MAX_FILE_CHARS = 20_000;
const OPENAI_TIMEOUT_MS = 180_000;
const DEFAULT_MODEL = "zai/glm-5.2";
const FALLBACK_MODEL = "anthropic/claude-fable-5";
const DEFAULT_BASE_URL = "https://llm.wavespeed.ai/v1";
const DEFAULT_PROVIDER = "wavespeed";
const RETRYABLE_MODEL_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function parseModelList(value: string | null): string[] {
  return (value || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
}

function resolveModels(requested: string | null, fallback: string | null): string[] {
  const configured = parseModelList(requested);
  const models = configured.length > 0 ? configured : [DEFAULT_MODEL];
  const fallbackModels = parseModelList(fallback);
  if (fallbackModels.length > 0) models.push(...fallbackModels);
  else models.push(FALLBACK_MODEL);
  return [...new Set(models)];
}

type ModelAttempt = {
  model: string;
  status?: number;
  ok: boolean;
  durationMs: number;
  error?: string;
};

class ModelHttpError extends Error {
  status: number;
  body: string;

  constructor(status: number, body: string) {
    super(`Model request failed with ${status}`);
    this.status = status;
    this.body = body;
  }
}

const JSON_ENVELOPE_INSTRUCTIONS = `You MUST respond with ONLY a single JSON object (no prose, no markdown fences) matching this exact TypeScript shape:

{
  "summary": string,                    // short one-line summary (used as task chip)
  "reply": string,                      // friendly markdown chat reply
  "brandKit": {
    "voice": string,
    "colors": string[],
    "fonts": string,
    "buttonStyle": string,
    "visualDirection": string,
    "animationStyle": string
  },
  "operations": Array<
    | { "type": "write", "path": string, "content": string }
    | { "type": "delete", "path": string }
  >
}

Rules:
- Output a single JSON object and nothing else. No \`\`\`json fences, no commentary.
- Every string must be valid JSON (escape newlines as \\n, escape quotes as \\").
- "operations" must contain at least one entry for any build/edit turn.
- Only include files you actually create or change.`;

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

// Extract a JSON object from a model reply that may be wrapped in markdown
// fences or surrounded by stray prose.
function extractJsonObject(raw: string): string | null {
  if (!raw) return null;
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1).trim();
}

function validateFilePath(path: string): string | null {
  if (!path || typeof path !== "string") return "Missing file path.";
  if (path.startsWith("/") || /^[a-z]:/i.test(path)) return `Invalid absolute path: ${path}`;
  if (path.includes("\\")) return `Use forward slashes in paths: ${path}`;
  if (path.split("/").some((part) => part === ".." || part === "")) return `Invalid relative path: ${path}`;
  if (/^(node_modules|\.git|dist|build|\.next)(\/|$)/.test(path)) return `Refusing to write generated output into ${path}`;
  return null;
}

function findLocalHtmlLinks(path: string, content: string): string[] {
  const links: string[] = [];
  const re = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content))) {
    const href = match[1].trim();
    if (!href || href.startsWith("#") || /^(https?:|\/\/|mailto:|tel:|javascript:)/i.test(href)) continue;
    if (!href.endsWith(".html") && !href.includes(".html#")) continue;
    const clean = href.split("#")[0].split("?")[0];
    const base = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
    const parts = (base + clean).split("/");
    const normalized: string[] = [];
    for (const part of parts) {
      if (!part || part === ".") continue;
      if (part === "..") normalized.pop();
      else normalized.push(part);
    }
    links.push(normalized.join("/"));
  }
  return links;
}

function validateGeneratedOutput(fileOps: Array<{ type: string; path: string; content?: string }>, existingFiles: Record<string, string>): string[] {
  const issues: string[] = [];
  const nextFiles = { ...existingFiles };
  for (const op of fileOps) {
    const pathIssue = validateFilePath(op.path);
    if (pathIssue) issues.push(pathIssue);
    if (op.type === "write" && typeof op.content === "string") nextFiles[op.path] = op.content;
    if (op.type === "delete") delete nextFiles[op.path];
  }
  for (const op of fileOps) {
    if (op.type !== "write" || typeof op.content !== "string") continue;
    if (/lorem ipsum|your headline here|feature 1|testimonial 1|TODO|FIXME/i.test(op.content)) {
      issues.push(`${op.path} contains placeholder or unfinished copy.`);
    }
    if (op.path.endsWith(".html")) {
      if (!/<title>[^<]{3,}<\/title>/i.test(op.content)) issues.push(`${op.path} is missing a meaningful <title>.`);
      if (!/<meta\s+name=["']description["']/i.test(op.content)) issues.push(`${op.path} is missing a meta description.`);
      if (!/<meta\s+name=["']viewport["']/i.test(op.content)) issues.push(`${op.path} is missing a responsive viewport meta tag.`);
      for (const link of findLocalHtmlLinks(op.path, op.content)) {
        if (!nextFiles[link]) issues.push(`${op.path} links to missing local page ${link}.`);
      }
    }
  }
  return [...new Set(issues)].slice(0, 12);
}


serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { messages = [], files = {}, userMessage, buildBrief = null, brandKit = null } = await req.json();
    const API_KEY = Deno.env.get("WAVESPEED_API_KEY") || Deno.env.get("OPENAI_API_KEY");
    const MODELS = resolveModels(Deno.env.get("AI_MODEL"), Deno.env.get("AI_FALLBACK_MODEL"));
    const BASE_URL = (Deno.env.get("AI_BASE_URL") || DEFAULT_BASE_URL).replace(/\/$/, "");
    const PROVIDER = Deno.env.get("AI_PROVIDER") || (BASE_URL.includes("wavespeed.ai") ? DEFAULT_PROVIDER : "openai-compatible");
    if (!API_KEY) throw new Error("WAVESPEED_API_KEY is not configured");

    const filesContext = buildFilesContext(files);

    const priorTranscript = (messages as Array<{ role: string; content: string }>)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join("\n\n");

    const briefBlock = `Project creative brief:\n${JSON.stringify(buildBrief, null, 2)}\n\nExisting brand kit:\n${JSON.stringify(brandKit, null, 2)}`;
    const filesBlock = `Current project files:\n\n${filesContext}`;
    const modelBlock = `Runtime model route:\nPrimary: ${MODELS[0]}\nFallbacks: ${MODELS.slice(1).join(", ") || "none"}\nProvider: ${PROVIDER}\nBase URL: ${BASE_URL}`;

    const chatMessages: Array<{ role: string; content: string }> = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "system", content: filesBlock },
      { role: "system", content: briefBlock },
      { role: "system", content: modelBlock },
      { role: "system", content: JSON_ENVELOPE_INSTRUCTIONS },
      ...messages,
      { role: "user", content: userMessage },
    ];

    const requestBody: Record<string, unknown> = {
      model: MODELS[0],
      messages: chatMessages,
      response_format: { type: "json_object" },
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);
    let data: any;
    let selectedModel = MODELS[0];
    const attempts: ModelAttempt[] = [];
    try {
      for (let i = 0; i < MODELS.length; i++) {
        const model = MODELS[i];
        const started = Date.now();
        try {
          const resp = await fetch(`${BASE_URL}/chat/completions`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${API_KEY}`,
              "Content-Type": "application/json",
            },
            signal: controller.signal,
            body: JSON.stringify({ ...requestBody, model }),
          });

          if (resp.status === 402) {
            const text = await resp.text();
            attempts.push({ model, status: resp.status, ok: false, durationMs: Date.now() - started, error: text.slice(0, 300) });
            return new Response(JSON.stringify({ error: "AI credits exhausted. Add funds in Settings → Workspace → Usage.", diagnostics: { provider: PROVIDER, attemptedModels: attempts } }), {
              status: 402,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }

          if (!resp.ok) {
            const text = await resp.text();
            attempts.push({ model, status: resp.status, ok: false, durationMs: Date.now() - started, error: text.slice(0, 300) });
            console.error(`${PROVIDER} generation error for ${model}:`, resp.status, text);
            if (i < MODELS.length - 1 && RETRYABLE_MODEL_STATUSES.has(resp.status)) continue;
            throw new ModelHttpError(resp.status, text);
          }

          data = await resp.json();
          selectedModel = model;
          attempts.push({ model, status: resp.status, ok: true, durationMs: Date.now() - started });
          break;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") throw e;
          if (e instanceof ModelHttpError) throw e;
          attempts.push({ model, ok: false, durationMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) });
          if (i < MODELS.length - 1) continue;
          throw e;
        }
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        return new Response(
          JSON.stringify({
            error: `Generation timed out after ${Math.round(OPENAI_TIMEOUT_MS / 1000)} seconds. Try a smaller request or ask for one page/section at a time.`,
            diagnostics: { provider: PROVIDER, attemptedModels: attempts },
          }),
          { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const status = e instanceof ModelHttpError ? e.status : 500;
      return new Response(JSON.stringify({ error: `${PROVIDER} generation error: ${status}`, diagnostics: { provider: PROVIDER, attemptedModels: attempts } }), {
        status: status === 429 ? 429 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!data) {
      return new Response(JSON.stringify({ error: "Model routing exhausted without a response.", diagnostics: { provider: PROVIDER, attemptedModels: attempts } }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const message = data.choices?.[0]?.message;
    const rawContent: string = message?.content ?? "";

    const jsonText = extractJsonObject(rawContent);
    if (!jsonText) {
      console.error("Model did not return JSON envelope. Raw:", rawContent.slice(0, 500));
      return new Response(
        JSON.stringify({ error: "Model did not return file changes. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let parsed: { summary?: string; reply?: string; brandKit?: any; operations?: any[] };
    const tryParse = (s: string) => JSON.parse(s);
    const sanitizeJson = (s: string) =>
      s
        // remove // line comments (avoid matching inside strings is hard; acceptable trade-off)
        .replace(/(^|[^:"'\\])\/\/[^\n\r]*/g, "$1")
        // remove /* block */ comments
        .replace(/\/\*[\s\S]*?\*\//g, "")
        // strip trailing commas
        .replace(/,(\s*[}\]])/g, "$1")
        // strip control chars
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
    try {
      parsed = tryParse(jsonText);
    } catch {
      try {
        parsed = tryParse(sanitizeJson(jsonText));
      } catch (e) {
        console.error("Failed to parse model JSON:", e, jsonText.slice(0, 500));
        return new Response(
          JSON.stringify({ error: "Failed to parse model response as JSON." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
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
          error: "Model returned no file changes. Try a more specific build request, or check the model/tool configuration.",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const qualityIssues = validateGeneratedOutput(fileOps, files);
    if (qualityIssues.length > 0) {
      return new Response(
        JSON.stringify({
          error: `Generated output failed quality checks:
- ${qualityIssues.join("\n- ")}
Please try again; revise the request or regenerate after addressing these checks.`,
          diagnostics: { provider: PROVIDER, model: selectedModel, attemptedModels: attempts, qualityIssues },
        }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const reply =
      (parsed.reply && String(parsed.reply).trim()) ||
      parsed.summary ||
      "Done.";

    return new Response(
      JSON.stringify({
        reply,
        summary: parsed.summary || `Updated project with ${selectedModel}`,
        fileOps,
        brandKit: parsed.brandKit,
        diagnostics: { provider: PROVIDER, model: selectedModel, fallbackUsed: selectedModel !== MODELS[0], attemptedModels: attempts, fileOps: fileOps.length },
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
