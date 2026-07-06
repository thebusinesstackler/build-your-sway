import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Sparkles, Clock, Github, ArrowUp } from "lucide-react";
import { createProject, saveProject, setSitePreview } from "@/lib/store";
import { useProjects } from "@/lib/useProject";
import { parseGithubUrl, importGithubRepo, projectFromRepo } from "@/lib/github";
import { getSitePreview } from "@/lib/github.functions";
import type { BuildBrief } from "@/lib/types";

export const Route = createFileRoute("/")({
  component: Home,
});

const EXAMPLE_PROMPTS = [
  "A landing page for a specialty coffee roaster",
  "A portfolio site for a freelance photographer",
  "A booking site for a yoga studio with pricing",
  "A SaaS dashboard for tracking fitness goals",
];

function Home() {
  const navigate = useNavigate();
  const projects = useProjects();
  const [prompt, setPrompt] = useState("");
  const [ghUrl, setGhUrl] = useState("");
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghProgress, setGhProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const vibe = "Distinctive, polished, conversion-focused, and matched to the user's prompt";

  function buildPrompt(text: string, brief: BuildBrief) {
    return [
      text,
      "",
      "Create a polished website that follows the user's request exactly. Infer the business, audience, and visual direction from the prompt instead of forcing a preset product category.",
      brief.vibe ? `- Visual guidance: ${brief.vibe}` : null,
      "- Ask through the generated UX only when information is truly missing; otherwise make tasteful, clearly reversible assumptions.",
      "- Prioritize a polished first impression, strong hero copy, persuasive sections, responsive design, and clear calls to action.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  function start() {
    const text = prompt.trim();
    if (!text) return;
    const brief: BuildBrief = {
      vibe,
      siteType: inferSiteType(text),
    };
    const enhancedPrompt = buildPrompt(text, brief);
    const nameSource = inferProjectName(text);
    const name = nameSource.length > 40 ? nameSource.slice(0, 40) + "…" : nameSource;
    const p = createProject(name, enhancedPrompt, brief);
    navigate({ to: "/project/$id", params: { id: p.id }, search: { q: enhancedPrompt } });
  }

  async function importRepo() {
    setGhError(null);
    const parsed = parseGithubUrl(ghUrl);
    if (!parsed) {
      setGhError("Enter a GitHub URL like https://github.com/owner/repo");
      return;
    }
    setGhBusy(true);
    setGhProgress({ loaded: 0, total: 0 });
    try {
      const { files, branch, envFilesFound } = await importGithubRepo(parsed, (p) =>
        setGhProgress({ loaded: p.loaded, total: p.total }),
      );
      if (Object.keys(files).length === 0) {
        throw new Error("No importable text files found in this repo.");
      }
      const project = projectFromRepo(parsed, files, branch, envFilesFound);
      saveProject(project);
      // Fire-and-forget: discover the live site and attach a screenshot thumbnail.
      getSitePreview({ data: { owner: parsed.owner, repo: parsed.repo } })
        .then((r) => setSitePreview(project.id, r.siteUrl, r.screenshotUrl))
        .catch(() => {
          /* non-fatal */
        });
      navigate({ to: "/project/$id", params: { id: project.id } });
    } catch (e) {
      setGhError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setGhBusy(false);
      setGhProgress(null);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold">SwayBuilder</span>
        </div>
        <button
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <Github className="h-4 w-4" /> Import from GitHub
        </button>
      </header>

      <main className="mx-auto max-w-5xl px-6">
        <section className="mx-auto flex min-h-[46vh] max-w-2xl flex-col items-center justify-center py-12 text-center">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            Build something with SwayBuilder
          </h1>
          <p className="mt-3 text-base text-muted-foreground">
            Describe a website or app and get a working, multi-page site you can edit, preview, and
            push to GitHub.
          </p>

          <div className="mt-8 w-full rounded-2xl border border-border bg-panel shadow-xl shadow-black/20 transition focus-within:border-primary/60">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  start();
                }
              }}
              placeholder="Describe the site you want to build…"
              rows={3}
              autoFocus
              className="w-full resize-none bg-transparent px-4 py-4 text-base outline-none placeholder:text-muted-foreground/70"
            />
            <div className="flex items-center justify-between px-3 pb-3">
              <span className="text-sm text-muted-foreground/70">
                ↵ to build · ⇧↵ for a new line
              </span>
              <button
                onClick={start}
                disabled={!prompt.trim()}
                aria-label="Start building"
                className="grid h-9 w-9 place-items-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {EXAMPLE_PROMPTS.map((example) => (
              <button
                key={example}
                onClick={() => setPrompt(example)}
                className="rounded-full border border-border bg-panel px-3.5 py-1.5 text-sm text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              >
                {example}
              </button>
            ))}
          </div>

          {showImport && (
            <div className="mt-6 w-full rounded-xl border border-border bg-panel p-4 text-left">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Github className="h-4 w-4" /> Import an existing repo
              </div>
              <div className="flex gap-2">
                <input
                  value={ghUrl}
                  onChange={(e) => setGhUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") importRepo();
                  }}
                  placeholder="https://github.com/owner/repo"
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary/60"
                />
                <button
                  onClick={importRepo}
                  disabled={ghBusy || !ghUrl.trim()}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
                >
                  {ghBusy
                    ? ghProgress && ghProgress.total > 0
                      ? `${ghProgress.loaded}/${ghProgress.total}`
                      : "Loading…"
                    : "Import"}
                </button>
              </div>
              {ghError && <p className="mt-2 text-sm text-destructive">{ghError}</p>}
            </div>
          )}
        </section>

        <section className="pb-16">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium text-muted-foreground">Your projects</h2>
            <button
              onClick={() => {
                const p = createProject("New project");
                navigate({ to: "/project/$id", params: { id: p.id } });
              }}
              className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground transition hover:text-foreground"
            >
              + Blank project
            </button>
          </div>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No projects yet. Describe something above to get started.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <Link
                  key={p.id}
                  to="/project/$id"
                  params={{ id: p.id }}
                  className="rounded-xl border border-border bg-panel p-4 transition hover:border-primary/50"
                >
                  <div className="truncate font-medium">{p.name}</div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    {timeAgo(p.updatedAt)} · {Object.keys(p.files).length} files
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function inferProjectName(prompt: string) {
  const cleaned = prompt
    .replace(/^(build|create|make|design|generate)\s+(me\s+)?(a|an|the)?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New website";
  return cleaned.length > 40 ? cleaned.slice(0, 40) + "…" : cleaned;
}

function inferSiteType(prompt: string) {
  const lower = prompt.toLowerCase();
  if (lower.includes("dashboard")) return "Dashboard";
  if (lower.includes("portfolio")) return "Portfolio";
  if (lower.includes("restaurant")) return "Restaurant website";
  if (lower.includes("shop") || lower.includes("store") || lower.includes("ecommerce"))
    return "E-commerce website";
  if (lower.includes("landing")) return "Landing page";
  return "Custom website";
}

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
