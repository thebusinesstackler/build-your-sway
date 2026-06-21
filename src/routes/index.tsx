import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Sparkles, Plus, ArrowRight, Trash2, Clock, Github, Loader2 } from "lucide-react";
import { createProject, deleteProject, saveProject, setSitePreview } from "@/lib/store";
import { useProjects } from "@/lib/useProject";
import { parseGithubUrl, importGithubRepo, projectFromRepo } from "@/lib/github";
import { getSitePreview } from "@/lib/github.functions";
import { generateThumbnail } from "@/lib/thumbnail";
import type { BuildBrief } from "@/lib/types";

const SITE_TYPES = [
  "Luxury SaaS",
  "Bold creator brand",
  "Local business",
  "E-commerce product",
  "Agency portfolio",
  "App launch page",
  "Event page",
  "Personal brand",
  "Restaurant/hospitality",
  "Real estate",
];

const VIBES = ["Premium", "Bold", "Playful", "Minimal", "Futuristic", "Warm"];

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const projects = useProjects();
  const [prompt, setPrompt] = useState("");
  const [ghUrl, setGhUrl] = useState("");
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghProgress, setGhProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [audience, setAudience] = useState("");
  const [goal, setGoal] = useState("Book calls or collect leads");
  const [vibe, setVibe] = useState(VIBES[0]);
  const [siteType, setSiteType] = useState(SITE_TYPES[0]);

  function buildPrompt(text: string, brief: BuildBrief) {
    return [
      text,
      "",
      "Create a scroll-stopping, conversion-focused website using this creative brief:",
      brief.businessName ? `- Business/name: ${brief.businessName}` : null,
      brief.siteType ? `- Website type: ${brief.siteType}` : null,
      brief.audience ? `- Target audience: ${brief.audience}` : null,
      brief.goal ? `- Primary goal: ${brief.goal}` : null,
      brief.vibe ? `- Visual vibe: ${brief.vibe}` : null,
      "- Prioritize a polished first impression, strong hero copy, persuasive sections, responsive design, and clear calls to action.",
    ].filter(Boolean).join("\n");
  }

  function start() {
    const text = prompt.trim();
    if (!text) return;
    const brief: BuildBrief = {
      businessName: businessName.trim() || undefined,
      audience: audience.trim() || undefined,
      goal: goal.trim() || undefined,
      vibe,
      siteType,
    };
    const enhancedPrompt = buildPrompt(text, brief);
    const nameSource = businessName.trim() || text;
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
        .catch(() => { /* non-fatal */ });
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
      {/* Top bar */}
      <header className="border-b border-border">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="truncate font-semibold tracking-tight">SwayBuilder</span>
          </div>
          <a
            href="https://platform.openai.com/docs"
            target="_blank"
            rel="noreferrer"
            className="shrink-0 text-xs text-muted-foreground hover:text-foreground sm:text-sm"
          >
            OpenAI Docs
          </a>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-3xl px-4 pt-10 pb-10 text-center sm:px-6 sm:pt-20 sm:pb-12">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-[var(--color-panel)] px-3 py-1 text-xs text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          Codex-powered no-code builder
        </div>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:mt-6 sm:text-5xl">
          Describe a site.<br />
          <span className="text-muted-foreground">Get a scroll-stopping first draft.</span>
        </h1>
        <p className="mt-3 text-sm text-muted-foreground sm:mt-4 sm:text-base">
          Type your idea, choose a vibe, and get a polished website you can refine through chat.
        </p>

        <div className="mt-8 rounded-xl border border-border bg-[var(--color-panel)] p-3 shadow-2xl shadow-black/40 focus-within:border-primary/60 transition sm:mt-10">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
            }}
            placeholder="A landing page for a boutique fitness coach who wants more consultation bookings…"
            className="w-full resize-none bg-transparent px-3 py-2 text-left text-sm outline-none placeholder:text-muted-foreground/60"
            rows={3}
          />
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <span className="hidden text-xs text-muted-foreground sm:inline">⌘ + Enter to launch</span>
            <button
              onClick={start}
              disabled={!prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
            >
              Build it <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 rounded-xl border border-border bg-[var(--color-panel)] p-4 text-left shadow-xl shadow-black/20 md:grid-cols-2">
          <label className="space-y-1 text-xs text-muted-foreground">
            Business or project name
            <input
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Apex Fitness Studio"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Target audience
            <input
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="e.g. busy professionals"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Primary goal
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Book calls, sell products, collect emails…"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Website type
            <select
              value={siteType}
              onChange={(e) => setSiteType(e.target.value)}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/60"
            >
              {SITE_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <div className="md:col-span-2">
            <div className="mb-2 text-xs text-muted-foreground">Visual vibe</div>
            <div className="flex flex-wrap gap-2">
              {VIBES.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setVibe(item)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    vibe === item
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Examples */}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {[
            "Landing page for an AI startup with waitlist signup",
            "Premium website for a local med spa",
            "Bold creator portfolio that sells a course",
            "Product page for an eco-friendly water bottle",
          ].map((s) => (
            <button
              key={s}
              onClick={() => setPrompt(s)}
              className="rounded-full border border-border bg-[var(--color-panel)] px-3 py-1 text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 transition"
            >
              {s}
            </button>
          ))}
        </div>

        {/* GitHub import */}
        <div className="mt-8 rounded-xl border border-border bg-[var(--color-panel)] p-4 text-left">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Github className="h-4 w-4" /> Import from GitHub
          </div>
          <p className="mb-3 text-xs text-muted-foreground">
            Paste a public GitHub repo URL to import its files into a new project.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={ghUrl}
              onChange={(e) => setGhUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !ghBusy) importRepo();
              }}
              placeholder="https://github.com/owner/repo"
              disabled={ghBusy}
              className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-primary/60 disabled:opacity-60"
            />
            <button
              onClick={importRepo}
              disabled={ghBusy || !ghUrl.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
            >
              {ghBusy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {ghProgress && ghProgress.total > 0
                    ? `${ghProgress.loaded}/${ghProgress.total}`
                    : "Loading…"}
                </>
              ) : (
                <>
                  <Github className="h-3.5 w-3.5" /> Import
                </>
              )}
            </button>
          </div>
          {ghError && (
            <div className="mt-2 text-xs text-destructive">{ghError}</div>
          )}
        </div>
      </section>


      {/* Projects */}
      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-24">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-medium text-muted-foreground">Your projects</h2>
          <button
            onClick={() => {
              const p = createProject("New project");
              navigate({ to: "/project/$id", params: { id: p.id } });
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-[var(--color-panel)] px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground transition"
          >
            <Plus className="h-3.5 w-3.5" /> Blank project
          </button>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-[var(--color-panel)]/40 p-10 text-center text-sm text-muted-foreground">
            No projects yet. Describe something above to get started.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <div
                key={p.id}
                className="group relative overflow-hidden rounded-lg border border-border bg-[var(--color-panel)] transition hover:border-primary/50"
              >
                <Link to="/project/$id" params={{ id: p.id }} className="block">
                  <div className="relative aspect-[5/3] w-full overflow-hidden border-b border-border bg-background">
                    <img
                      src={p.thumbnail || generateThumbnail(p)}
                      alt=""
                      className="h-full w-full object-cover transition group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="p-4">
                    <div className="font-medium truncate">{p.name}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {timeAgo(p.updatedAt)} · {Object.keys(p.files).length} files
                    </div>
                    {p.description && (
                      <div className="mt-2 text-xs text-muted-foreground line-clamp-2">
                        {p.description}
                      </div>
                    )}
                  </div>
                </Link>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    if (confirm(`Delete "${p.name}"?`)) deleteProject(p.id);
                  }}
                  className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground opacity-0 transition hover:bg-accent hover:text-destructive group-hover:opacity-100"
                  aria-label="Delete project"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
