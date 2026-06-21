import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Sparkles, Plus, ArrowRight, Trash2, Clock, Github, Loader2 } from "lucide-react";
import { createProject, deleteProject, saveProject, setSitePreview } from "@/lib/store";
import { useProjects } from "@/lib/useProject";
import { parseGithubUrl, importGithubRepo, projectFromRepo } from "@/lib/github";
import { getSitePreview } from "@/lib/github.functions";
import { generateThumbnail } from "@/lib/thumbnail";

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

  function start() {
    const text = prompt.trim();
    if (!text) return;
    const name = text.length > 40 ? text.slice(0, 40) + "…" : text;
    const p = createProject(name, text);
    navigate({ to: "/project/$id", params: { id: p.id }, search: { q: text } });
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
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="font-semibold tracking-tight">SwayBuilder</span>
          </div>
          <a
            href="https://platform.openai.com/docs"
            target="_blank"
            rel="noreferrer"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            OpenAI Docs
          </a>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-3xl px-6 pt-20 pb-12 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-[var(--color-panel)] px-3 py-1 text-xs text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          Codex-powered no-code builder
        </div>
        <h1 className="mt-6 text-5xl font-semibold tracking-tight">
          Describe an app.<br />
          <span className="text-muted-foreground">Watch it build itself.</span>
        </h1>
        <p className="mt-4 text-base text-muted-foreground">
          Type what you want, get a working web app. Iterate through a Codex-style chat.
        </p>

        <div className="mt-10 rounded-xl border border-border bg-[var(--color-panel)] p-3 shadow-2xl shadow-black/40 focus-within:border-primary/60 transition">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
            }}
            placeholder="A pomodoro timer with neon UI and a soothing chime…"
            className="w-full resize-none bg-transparent px-3 py-2 text-left text-sm outline-none placeholder:text-muted-foreground/60"
            rows={3}
          />
          <div className="flex items-center justify-between px-2 pt-1">
            <span className="text-xs text-muted-foreground">⌘ + Enter to launch</span>
            <button
              onClick={start}
              disabled={!prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
            >
              Build it <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Examples */}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {[
            "Markdown editor with live preview",
            "Tic-tac-toe with neon style",
            "Personal finance dashboard mockup",
            "Landing page for an AI startup",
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
      <section className="mx-auto max-w-6xl px-6 pb-24">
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
