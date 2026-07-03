import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import {
  addMessage,
  completeTask,
  failTask,
  failStaleRunningTasks,
  restoreTask,
  saveFile,
  saveProject,
  setSitePreview,
  setThumbnail,
  startTask,
} from "@/lib/store";
import { useProject } from "@/lib/useProject";
import { generate } from "@/lib/generate";
import { composePreview } from "@/lib/preview";
import { getSitePreview, importRepoServer } from "@/lib/github.functions";
import { FileTree } from "@/components/file-tree";
import { CodeEditor } from "@/components/code-editor";
import { ConnectGithubButton } from "@/components/connect-github-button";
import { PushToGithub } from "@/components/push-to-github";
import type { Project, Task } from "@/lib/types";

type IconProps = { className?: string };

const STALE_TASK_MS = 2 * 60 * 1000;
const MIN_BUILD_VISIBILITY_MS = 12_000;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isModelQuestion(text: string) {
  return /\b(model|glm|fable|wavespeed|wave speed|provider|fallback|fall back|ai engine)\b/i.test(text) &&
    /\b(what|which|using|use|uses|configured|running|powered|provider|fallback|fall back)\b/i.test(text);
}

function modelAnswer(project: Project | null | undefined, genMode: "fast" | "agent") {
  const latestDiagnostics = [...(project?.tasks ?? [])].reverse().find((task) => task.diagnostics)?.diagnostics;
  const attempts = latestDiagnostics?.attemptedModels
    ?.map((attempt) => `${attempt.ok ? "✓" : "•"} ${attempt.model}${attempt.status ? ` (${attempt.status})` : ""}`)
    .join("\n");
  return [
    `Fast mode is configured for WaveSpeed AI through the OpenAI-compatible gateway.`,
    `Primary model: \`zai/glm-5.2\` (GLM 5.2).`,
    `Fallback model: \`anthropic/claude-fable-5\` when the primary model has a retryable failure.`,
    `Current composer mode: **${genMode === "agent" ? "Agent" : "Fast"}**. Agent mode uses the configured Codex worker instead of the WaveSpeed fast generator.`,
    latestDiagnostics?.model ? `Last completed run used: \`${latestDiagnostics.model}\`${latestDiagnostics.fallbackUsed ? " after fallback" : ""}.` : `No completed generation diagnostics are available yet for this project.`,
    attempts ? `\nRecent model attempts:\n${attempts}` : "",
  ].filter(Boolean).join("\n\n");
}


function SvgIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function Sparkles(props: IconProps) {
  return <SvgIcon {...props}><path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" /><path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z" /><path d="m5 4 .7 2.3L8 7l-2.3.7L5 10l-.7-2.3L2 7l2.3-.7L5 4Z" /></SvgIcon>;
}

function Send(props: IconProps) {
  return <SvgIcon {...props}><path d="m22 2-7 20-4-9-9-4 20-7Z" /><path d="M22 2 11 13" /></SvgIcon>;
}

function Eye(props: IconProps) {
  return <SvgIcon {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></SvgIcon>;
}

function Code(props: IconProps) {
  return <SvgIcon {...props}><path d="m16 18 6-6-6-6" /><path d="m8 6-6 6 6 6" /></SvgIcon>;
}

function RotateCcw(props: IconProps) {
  return <SvgIcon {...props}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 3v6h6" /></SvgIcon>;
}

function ExternalLink(props: IconProps) {
  return <SvgIcon {...props}><path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></SvgIcon>;
}

function Download(props: IconProps) {
  return <SvgIcon {...props}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></SvgIcon>;
}

function CircleCheck(props: IconProps) {
  return <SvgIcon {...props}><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></SvgIcon>;
}

const routeApi = getRouteApi("/project/$id");

function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className ?? ""}`}
      aria-hidden="true"
    />
  );
}

export function ProjectPage() {
  const { id } = routeApi.useParams();
  const { q } = routeApi.useSearch();
  const project = useProject(id);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [view, setView] = useState<"preview" | "code" | "changes" | "logs">("preview");
  const [mode, setMode] = useState<"chat" | "build">("chat");
  const [genMode, setGenMode] = useState<"fast" | "agent">(() => {
    if (typeof window === "undefined") return "fast";
    return (localStorage.getItem("swaybuilder.genMode") as "fast" | "agent") || "fast";
  });
  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("swaybuilder.genMode", genMode);
  }, [genMode]);
  const [filesCollapsed, setFilesCollapsed] = useState(false);
  const [previewSize, setPreviewSize] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [mobileTab, setMobileTab] = useState<"chat" | "files" | "workspace">("chat");
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [autoSent, setAutoSent] = useState(false);
  const [reimporting, setReimporting] = useState(false);
  const [detectingSite, setDetectingSite] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState("");

  const saveLiveUrl = (raw: string) => {
    if (!project) return;
    let url = raw.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try { new URL(url); } catch { return; }
    setSitePreview(project.id, url, null);
    setShowUrlInput(false);
    setUrlInput("");
  };

  const detectSite = async () => {
    if (!project?.githubOwner || !project?.githubRepo) return;
    setDetectingSite(true);
    try {
      const r = await getSitePreview({
        data: { owner: project.githubOwner, repo: project.githubRepo },
      });
      if (r.siteUrl) setSitePreview(project.id, r.siteUrl, r.screenshotUrl);
      else setShowUrlInput(true);
    } catch {
      setShowUrlInput(true);
    } finally {
      setDetectingSite(false);
    }
  };

  const reimport = async () => {
    if (!project?.githubOwner || !project?.githubRepo) return;
    setReimporting(true);
    try {
      const res = await importRepoServer({
        data: { owner: project.githubOwner, repo: project.githubRepo },
      });
      const updated: Project = {
        ...project,
        files: res.files,
        envFilesFound: res.envFilesFound,
        updatedAt: Date.now(),
      };
      saveProject(updated);
      addMessage(project.id, {
        role: "system",
        content: `Reimported ${Object.keys(res.files).length} files from github.com/${project.githubOwner}/${project.githubRepo}@${res.branch}`,
      });
    } catch (e: any) {
      addMessage(project.id, { role: "system", content: `Reimport failed: ${e?.message ?? e}` });
    } finally {
      setReimporting(false);
    }
  };

  useEffect(() => {
    if (!project) return;
    failStaleRunningTasks(project.id, STALE_TASK_MS);
  }, [project?.id]);

  useEffect(() => {
    if (!project) return;
    if (!project.githubOwner || !project.githubRepo) return;
    if (project.siteUrl || project.screenshotUrl) return;
    if (detectingSite) return;
    void detectSite();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, project?.githubOwner, project?.githubRepo]);

  const files = project?.files ?? {};
  const fileList = useMemo(() => Object.keys(files).sort(), [files]);

  useEffect(() => {
    if (!activeFile && fileList.length > 0) {
      const preferred =
        fileList.find((p) => p === "README.md") ??
        fileList.find((p) => p === "package.json") ??
        fileList.find((p) => p.endsWith("index.html")) ??
        fileList[0];
      setActiveFile(preferred);
    }
    if (activeFile && !files[activeFile] && fileList.length > 0) setActiveFile(fileList[0]);
  }, [fileList, activeFile, files]);

  const pageList = useMemo(() => fileList.filter((p) => p.endsWith(".html")), [fileList]);
  const [activePage, setActivePage] = useState<string | null>(null);
  useEffect(() => {
    if (pageList.length === 0) { if (activePage !== null) setActivePage(null); return; }
    if (!activePage || !pageList.includes(activePage)) {
      const preferred =
        pageList.find((p) => p === "index.html") ??
        pageList.find((p) => p.endsWith("/index.html")) ??
        pageList[0];
      setActivePage(preferred);
    }
  }, [pageList, activePage]);
  const previewDoc = useMemo(() => composePreview(files, activePage ?? undefined), [files, activePage]);

  const previewable =
    fileList.some((p) => p.endsWith(".html")) || !!project?.siteUrl || !!project?.screenshotUrl;
  const runningTask = project?.tasks.find((task) => task.status === "running");

  async function send(text: string, intent: "chat" | "build" = mode) {
    const trimmed = text.trim();
    if (!trimmed || busy || !project) return;
    setInput("");
    addMessage(project.id, { role: "user", content: trimmed });

    if (intent === "chat" && isModelQuestion(trimmed)) {
      addMessage(project.id, { role: "assistant", content: modelAnswer(project, genMode) });
      return;
    }

    setBusy(true);
    const task = startTask(project.id, trimmed);
    setView("preview");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const startedAt = Date.now();
      const res = await generate({
        messages: project.messages,
        files: project.files,
        userMessage: trimmed,
        buildBrief: project.buildBrief,
        brandKit: project.brandKit,
        signal: controller.signal,
        generationMode: genMode,
      });
      const remainingBuildTime = MIN_BUILD_VISIBILITY_MS - (Date.now() - startedAt);
      if (remainingBuildTime > 0 && !controller.signal.aborted) await delay(remainingBuildTime);
      completeTask(project.id, task.id, {
        fileOps: res.fileOps,
        summary: res.summary,
        assistantReply: res.reply,
        brandKit: res.brandKit,
        diagnostics: res.diagnostics,
      });
      const firstWritten = res.fileOps.find((op) => op.type === "write");
      if (firstWritten) setActiveFile(firstWritten.path);
      if (res.fileOps.some((op) => op.type === "write" && op.path.endsWith(".html"))) {
        setView("preview");
      }
      setMode("chat");
    } catch (e: any) {
      const isAbort = e?.name === "AbortError" || controller.signal.aborted;
      failTask(project.id, task.id, isAbort ? "Canceled" : e?.message || "Generation failed");
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function cancelGeneration() {
    abortRef.current?.abort();
  }

  useEffect(() => {
    if (!project || autoSent) return;
    if (q && project.messages.length === 0 && !busy) {
      setAutoSent(true);
      send(q);
    }
  }, [project, q, autoSent, busy]);

  if (project === undefined) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-muted-foreground text-sm">
        Loading…
      </div>
    );
  }
  if (project === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-muted-foreground">
        Project not found.
        <Link to="/" className="ml-2 underline">Go home</Link>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[#050609] text-foreground">
      <LovableSidebar project={project} fileCount={fileList.length} tasks={project.tasks} />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-l-[28px] border-l border-t border-[#26213a] bg-[#090a0f] shadow-2xl shadow-black/60">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2027] bg-[#0b0c12] px-3 py-2 sm:px-4">
        <Link to="/" className="flex min-w-0 items-center gap-2">
          <div className="grid h-6 w-6 shrink-0 place-items-center rounded bg-primary text-primary-foreground">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold">SwayBuilder</span>
          <span className="text-muted-foreground">/</span>
          <span className="max-w-[18ch] truncate text-sm sm:max-w-[40ch]">{project.name}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectGithubButton />
          {project.githubOwner && project.githubRepo && (
            <button
              onClick={reimport}
              disabled={reimporting}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
              title="Re-fetch files from GitHub"
            >
              {reimporting ? <Spinner className="h-3 w-3" /> : <Download className="h-3 w-3" />}
              <span className="hidden sm:inline">{reimporting ? "Importing…" : "Reimport"}</span>
            </button>
          )}
          <PushToGithub project={project} />
          <button
            onClick={() => {
              const blob = new Blob([previewDoc], { type: "text/html" });
              window.open(URL.createObjectURL(blob), "_blank");
            }}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="h-3 w-3" /> <span className="hidden sm:inline">Open</span>
          </button>
        </div>
      </header>

      {/* Mobile tab switcher */}
      <div className="flex border-b border-border bg-[var(--color-panel)] lg:hidden">
        {(["chat", "files", "workspace"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setMobileTab(tab)}
            className={`flex-1 px-3 py-2 text-xs font-medium capitalize transition-colors ${
              mobileTab === tab
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-foreground"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {project.envFilesFound && project.envFilesFound.length > 0 && (
        <div className="border-b border-border bg-amber-500/5 px-4 py-1.5 text-[11px] text-amber-300/90">
          Imported {project.envFilesFound.length} env file(s): <code className="font-mono">{project.envFilesFound.join(", ")}</code>.
          Real secrets are usually gitignored — paste them into <code className="font-mono">.env</code>.
        </div>
      )}

      <GeneratorHero
        input={input}
        setInput={setInput}
        busy={busy}
        onGenerate={() => { setMode("build"); send(input || "Create a polished AI video generator dashboard matching the current product direction.", "build"); }}
      />

      <div className={`min-h-0 flex-1 overflow-hidden border-t border-[#1d2027] lg:grid ${filesCollapsed ? "lg:grid-cols-[minmax(280px,24%)_42px_1fr]" : "lg:grid-cols-[minmax(280px,24%)_minmax(210px,18%)_1fr]"}`}>
        <div className={`h-full min-h-0 ${mobileTab === "chat" ? "flex" : "hidden"} lg:flex`}>
          <aside className="flex h-full min-h-0 w-full flex-col border-r border-border bg-[rgba(16,19,26,0.88)] shadow-2xl shadow-black/30 backdrop-blur">
            <div className="border-b border-border p-3">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold">AI project partner</div>
                  <div className="text-[11px] text-muted-foreground">Strategist · UX designer · full-stack builder</div>
                </div>
                <div className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-1 text-[10px] text-sky-300">GLM 5.2 ready</div>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background/70 p-1 text-xs">
                {(["chat", "build"] as const).map((item) => (
                  <button key={item} onClick={() => setMode(item)} className={`rounded-lg px-3 py-2 font-medium capitalize transition ${mode === item ? "bg-primary text-primary-foreground shadow-lg shadow-primary/20" : "text-muted-foreground hover:text-foreground"}`}>
                    {item} mode
                  </button>
                ))}
              </div>
            </div>
            <ChatPane
              messages={project.messages}
              tasks={project.tasks}
              busy={busy}
              mode={mode}
              onRestore={(taskId) => restoreTask(project.id, taskId)}
            />
            <div className="border-t border-border p-3">
              <div className="rounded-md border border-border bg-background focus-within:border-primary/50">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input, mode); }
                  }}
                  placeholder={busy ? "Building the project…" : mode === "chat" ? "Discuss pages, features, audience, design style…" : "Describe what to build or improve…"}
                  disabled={busy}
                  className="w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60"
                  rows={2}
                />
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted-foreground">↵ send · ⇧↵ newline</span>
                    <div className="ml-1 inline-flex overflow-hidden rounded border border-border text-[10px]">
                      <button
                        type="button"
                        onClick={() => setGenMode("fast")}
                        className={`px-1.5 py-0.5 ${genMode === "fast" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                        title="Fast: WaveSpeed GLM 5.2 with Fable fallback"
                      >
                        Fast
                      </button>
                      <button
                        type="button"
                        onClick={() => setGenMode("agent")}
                        className={`px-1.5 py-0.5 border-l border-border ${genMode === "agent" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                        title="Agent: external Codex worker (slower, runs build/checks)"
                      >
                        Agent
                      </button>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (busy) { cancelGeneration(); return; }
                      send(input, mode);
                    }}
                    disabled={!busy && !input.trim()}
                    title={busy ? "Stop generation" : "Send"}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium disabled:opacity-40 ${busy ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground"}`}
                  >
                    {busy ? (
                      <span className="inline-block h-3 w-3 rounded-sm bg-current" aria-hidden="true" />
                    ) : (
                      <Send className="h-3 w-3" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <div className={`h-full min-h-0 ${mobileTab === "files" ? "flex" : "hidden"} lg:flex`}>
          <section className="flex h-full min-h-0 w-full flex-col bg-[rgba(16,19,26,0.82)] border-r border-border backdrop-blur">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-[10px] uppercase tracking-wide text-muted-foreground">
              <button onClick={() => setFilesCollapsed((v) => !v)} className="rounded border border-border px-1.5 py-1 hover:text-foreground">{filesCollapsed ? "→" : "←"}</button>
              {!filesCollapsed && <span className="font-medium">Explorer</span>}
              {!filesCollapsed && <span className="ml-auto rounded bg-accent px-1.5 py-0.5 text-foreground">{fileList.length}</span>}
            </div>
            {!filesCollapsed && <div className="flex-1 overflow-y-auto py-1">
              {fileList.length === 0 ? (
                <div className="space-y-2 px-3 py-4 text-[11px] text-muted-foreground">
                  <p>No files yet.</p>
                  {project.githubOwner && project.githubRepo && (
                    <button
                      onClick={reimport}
                      disabled={reimporting}
                      className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-50"
                    >
                      {reimporting ? <Spinner className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                      Import from GitHub
                    </button>
                  )}
                </div>
              ) : (
                <FileTree files={fileList} activePath={activeFile} onSelect={setActiveFile} tasks={project.tasks} />
              )}
            </div>}
          </section>
        </div>

        <div className={`h-full min-h-0 ${mobileTab === "workspace" ? "flex" : "hidden"} lg:flex`}>
          <section className="flex h-full min-h-0 w-full flex-col">
            <div className="flex items-center gap-2 border-b border-border bg-[rgba(16,19,26,0.86)] px-3 py-2 backdrop-blur">
              <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs">
                <button
                  onClick={() => setView("code")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "code" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  <Code className="h-3 w-3" /> Code
                </button>
                <button
                  onClick={() => setView("preview")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "preview" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  <Eye className="h-3 w-3" /> Preview
                </button>
                <button
                  onClick={() => setView("changes")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "changes" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  Changes
                </button>
                <button
                  onClick={() => setView("logs")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "logs" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  Logs
                </button>
              </div>
              {view === "code" && activeFile && (
                <span className="ml-2 truncate font-mono text-[11px] text-muted-foreground">{activeFile}</span>
              )}
              <div className="ml-auto flex items-center gap-2">
                {showUrlInput && (
                  <form
                    onSubmit={(e) => { e.preventDefault(); saveLiveUrl(urlInput); }}
                    className="flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://your-app.vercel.app"
                      className="w-[260px] rounded border border-border bg-background px-2 py-1 text-[11px] outline-none focus:border-primary/60"
                    />
                    <button type="submit" className="rounded border border-border bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground">Save</button>
                    <button type="button" onClick={() => { setShowUrlInput(false); setUrlInput(""); }} className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:text-foreground">Cancel</button>
                  </form>
                )}
                {!showUrlInput && view === "preview" && project.githubOwner && project.githubRepo && !project.siteUrl && (
                  <button
                    onClick={detectSite}
                    disabled={detectingSite}
                    className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    {detectingSite ? <Spinner className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {detectingSite ? "Detecting…" : "Detect live URL"}
                  </button>
                )}
                {!showUrlInput && view === "preview" && (
                  <div className="hidden items-center rounded border border-border bg-background p-0.5 sm:flex">{(["desktop", "tablet", "mobile"] as const).map((s) => <button key={s} onClick={() => setPreviewSize(s)} className={`rounded px-2 py-1 text-[10px] capitalize ${previewSize === s ? "bg-accent text-foreground" : "text-muted-foreground"}`}>{s}</button>)}</div>
                )}
                {!showUrlInput && view === "preview" && (
                  <button
                    onClick={() => { setUrlInput(project.siteUrl ?? ""); setShowUrlInput(true); }}
                    className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    {project.siteUrl ? "Change URL" : "Set live URL"}
                  </button>
                )}
                {project.siteUrl && (
                  <a href={project.siteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 truncate rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground" title={project.siteUrl}>
                    <ExternalLink className="h-3 w-3" /> Open
                  </a>
                )}
              </div>
            </div>

              {view === "preview" && pageList.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-background/40 px-2 py-1">
                <span className="px-1 text-[10px] uppercase tracking-wide text-muted-foreground">Pages</span>
                {pageList.map((p) => {
                  const label = p.replace(/^.*\//, "").replace(/\.html$/, "") || "index";
                  return (
                    <button
                      key={p}
                      onClick={() => {
                        setActivePage(p);
                        setActiveFile(p);
                      }}
                      title={p}
                      className={`shrink-0 rounded px-2 py-1 text-[11px] font-mono transition-colors ${
                        activePage === p ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

              <div className="relative min-h-0 flex-1 overflow-hidden bg-background">
                {view === "preview" ? (
                  previewable && pageList.length > 0 ? (
                    <PreviewFrame doc={previewDoc} projectId={project.id} size={previewSize} />
                  ) : project.siteUrl || project.screenshotUrl ? (
                    <SitePreview project={project} />
                  ) : !previewable ? (
                    <NoPreviewHint
                      hasGithub={!!(project.githubOwner && project.githubRepo)}
                      onSetUrl={() => setShowUrlInput(true)}
                      onDetect={detectSite}
                      detecting={detectingSite}
                    />
                  ) : (
                    <PreviewFrame doc={previewDoc} projectId={project.id} size={previewSize} />
                  )
                ) : view === "changes" ? (
                  <ChangesPanel tasks={project.tasks} />
                ) : view === "logs" ? (
                  <LogsPanel tasks={project.tasks} />
                ) : (
                  <CodeEditor
                    path={activeFile}
                    value={activeFile ? (files[activeFile] ?? "") : "// Select a file from the explorer"}
                    onChange={
                      activeFile
                        ? (content) => saveFile(project.id, activeFile, content)
                        : undefined
                    }
                  />
                )}
                {view === "preview" && (busy || runningTask) && (
                  <BuildingPreviewOverlay prompt={runningTask?.prompt ?? "Applying your request"} />
                )}
              </div>
          </section>
        </div>
      </div>
      </main>
    </div>
  );
}

function LovableSidebar({ project, fileCount, tasks }: { project: Project; fileCount: number; tasks: Task[] }) {
  const nav = ["Dashboard", "Super Computer", "CREATE", "AI TOOLS", "AI Twin", "AI Spokesperson", "Hook Engine", "Video Repo"];
  const done = tasks.filter((task) => task.status === "done").length;
  return (
    <aside className="hidden h-screen w-[230px] shrink-0 flex-col border-r border-[#171922] bg-[#07080d] px-3 py-4 lg:flex">
      <Link to="/" className="mb-8 flex items-center gap-3 px-2">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 text-white shadow-lg shadow-violet-500/25">
          <Sparkles className="h-5 w-5" />
        </div>
        <div>
          <div className="text-xs font-black uppercase tracking-[0.22em] text-white">Video</div>
          <div className="-mt-1 bg-gradient-to-r from-cyan-300 to-violet-300 bg-clip-text text-lg font-black text-transparent">AI PRO</div>
        </div>
      </Link>
      <nav className="space-y-1 text-sm">
        {nav.map((item) => (
          <button
            key={item}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${item === "Video Repo" ? "bg-violet-500/14 text-violet-300" : item === item.toUpperCase() ? "text-[10px] font-semibold tracking-widest text-slate-500" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}
          >
            <span>{item}</span>
            {(item === "Super Computer" || item === "AI Spokesperson" || item === "Hook Engine") && <span className="rounded-full border border-violet-400/30 bg-violet-500/15 px-1.5 py-0.5 text-[9px] text-violet-300">Beta</span>}
          </button>
        ))}
      </nav>
      <div className="mt-auto rounded-xl border border-[#242735] bg-[#0d0f16] p-3">
        <div className="mb-2 flex items-center justify-between text-xs text-slate-400"><span>FREE PLAN</span><span>Upgrade ›</span></div>
        <div className="text-lg font-bold text-white"><span className="text-red-400">{done}</span><span className="text-xs text-slate-500"> / {Math.max(fileCount, 600)} credits</span></div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full w-1/4 rounded-full bg-gradient-to-r from-red-500 to-violet-500" /></div>
        <div className="mt-3 text-[11px] text-red-300">Running low — upgrade to keep creating</div>
      </div>
      <div className="mt-6 px-3 text-sm text-slate-400">↪ Sign Out</div>
    </aside>
  );
}

function GeneratorHero({ input, setInput, busy, onGenerate }: { input: string; setInput: (value: string) => void; busy: boolean; onGenerate: () => void }) {
  return (
    <section className="hidden border-b border-[#12151d] bg-[#090a0f] px-4 py-4 xl:block">
      <div className="mx-auto max-w-[760px] rounded-2xl border border-violet-500/25 bg-[#11131a] shadow-2xl shadow-violet-950/20">
        <div className="flex items-center gap-3 border-b border-[#242735] px-4 py-3">
          <button className="rounded-full bg-violet-500/20 px-4 py-1.5 text-sm font-semibold text-violet-300">▷ Ad Video</button>
          <button className="text-sm font-medium text-slate-400">▣ Motion Video <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-white">Beta</span></button>
        </div>
        <div className="p-4">
          <div className="mb-3 flex gap-2 text-xs"><span className="rounded-lg bg-[#090a0f] px-3 py-1.5 text-white">🖼️ Image → Video</span><span className="rounded-lg bg-[#090a0f] px-3 py-1.5 text-slate-400">📝 Text → Video</span></div>
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400"><span>Prompt</span><span className="normal-case tracking-normal text-white">↻ Rewrite &nbsp; ✨ Enhance &nbsp; <span className="rounded bg-violet-500 px-2 py-1">Auto</span></span></div>
          <textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Upload your product image or reference video and describe your idea" className="h-20 w-full resize-none rounded-xl border border-[#2b3040] bg-[#090a0f] px-3 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-violet-400" />
          <div className="mt-4 grid grid-cols-3 gap-3">
            {["Pick Product", "Add Image", "Reference Video"].map((label) => <button key={label} className="rounded-xl border border-[#222631] bg-[#0b0c12] px-4 py-5 text-center text-xs font-semibold text-white hover:border-violet-400/60"><div className="mx-auto mb-2 grid h-8 w-8 place-items-center rounded-full bg-violet-500/20 text-violet-300">✦</div>{label}<div className="mt-1 text-[10px] font-normal text-slate-500">{label === "Pick Product" ? "From your library" : label === "Add Image" ? "Upload a photo" : "Match this style"}</div></button>)}
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button className="rounded-xl bg-black px-5 py-2 text-xs text-white">Guided⌄</button><button className="rounded-xl bg-black px-5 py-2 text-xs text-white">10s⌄</button><button className="rounded-xl border border-[#2b3040] px-5 py-2 text-xs text-white">🔒 Lock Product</button>
            <button onClick={onGenerate} disabled={busy} className="ml-auto rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 px-10 py-2.5 text-sm font-bold text-white shadow-lg shadow-violet-500/30 disabled:opacity-60">{busy ? "Generating…" : "✨ Generate"}</button>
          </div>
        </div>
      </div>
    </section>
  );
}

function ChangesPanel({ tasks }: { tasks: Task[] }) {
  const applied = [...tasks].reverse().filter((task) => task.fileOps?.length);
  if (applied.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
        No AI file changes yet. Ask SwayBuilder for a change, then review the touched files here.
      </div>
    );
  }
  return (
    <div className="h-full overflow-auto p-4">
      <div className="mb-3 text-xs uppercase tracking-wide text-muted-foreground">Recent changes</div>
      <div className="space-y-3">
        {applied.map((task) => (
          <div key={task.id} className="rounded-lg border border-border bg-[var(--color-panel)] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{task.summary ?? task.prompt}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {new Date(task.createdAt).toLocaleString()} · {task.fileOps?.length ?? 0} file operation(s)
                </div>
              </div>
              <span className="rounded border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-400">
                {task.status}
              </span>
            </div>
            <div className="divide-y divide-border overflow-hidden rounded border border-border bg-background">
              {task.fileOps?.map((op, i) => (
                <div key={`${task.id}-${i}`} className="flex items-center gap-3 px-3 py-2 text-xs">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      op.type === "write"
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-destructive/10 text-destructive"
                    }`}
                  >
                    {op.type}
                  </span>
                  <span className="truncate font-mono text-muted-foreground">{op.path}</span>
                  {op.type === "write" && (
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {op.content.length.toLocaleString()} chars
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LogsPanel({ tasks }: { tasks: Task[] }) {
  const items = [...tasks].reverse();
  if (items.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-lg rounded-lg border border-border bg-[var(--color-panel)] p-5 text-sm">
          <div className="mb-2 font-semibold text-foreground">Codex status</div>
          <p className="text-muted-foreground">
            No build activity yet. Send a prompt and this panel will show whether Codex returned file changes,
            how many files changed, and any generation errors.
          </p>
          <div className="mt-4 rounded border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground">
            Required fast env: WAVESPEED_API_KEY<br />
            Optional fast env: AI_MODEL, AI_FALLBACK_MODEL, AI_BASE_URL<br />
            Default route: zai/glm-5.2 → anthropic/claude-fable-5
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="h-full overflow-auto bg-[#070708] p-4 font-mono text-xs">
      <div className="mb-3 text-muted-foreground">agent activity</div>
      <div className="space-y-2">
        {items.map((task) => (
          <div key={task.id} className="rounded border border-border bg-background/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  task.status === "done"
                    ? "bg-emerald-500/10 text-emerald-400"
                    : task.status === "failed"
                      ? "bg-destructive/10 text-destructive"
                      : "bg-primary/10 text-primary"
                }`}
              >
                {task.status}
              </span>
              <span className="text-muted-foreground">{new Date(task.createdAt).toLocaleTimeString()}</span>
              <span className="truncate text-foreground">{task.prompt}</span>
            </div>
            {task.summary && <div className="mt-2 text-muted-foreground">summary: {task.summary}</div>}
            {task.error && <div className="mt-2 text-destructive">error: {task.error}</div>}
            <div className="mt-2 text-muted-foreground">
              files: before {Object.keys(task.filesBefore).length}
              {task.filesAfter ? ` → after ${Object.keys(task.filesAfter).length}` : ""}
              {task.fileOps ? ` · ops ${task.fileOps.length}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function BuildingPreviewOverlay({ prompt }: { prompt: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/70 backdrop-blur-[2px]">
      <div className="mx-4 w-full max-w-md rounded-xl border border-primary/30 bg-[var(--color-panel)]/95 p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-3">
          <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Spinner className="h-5 w-5" />
            <span className="absolute h-10 w-10 animate-ping rounded-full border border-primary/30" />
          </span>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              Building<span className="animate-pulse">…</span>
            </div>
            <div className="text-xs text-muted-foreground">SwayBuilder is applying your request.</div>
          </div>
        </div>
        <div className="truncate rounded border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
          “{prompt}”
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-background">
          <div className="h-full w-1/2 animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}

function NoPreviewHint({
  hasGithub,
  onSetUrl,
  onDetect,
  detecting,
}: {
  hasGithub: boolean;
  onSetUrl: () => void;
  onDetect: () => void;
  detecting: boolean;
}) {
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-border bg-[var(--color-panel)] p-6 text-sm">
        <h3 className="mb-2 text-base font-semibold text-foreground">This is a framework project</h3>
        <p className="mb-4 text-muted-foreground">
          React, Vite, and Next.js apps need a build step, so we can't run them inside the preview iframe.
          Paste your deployed URL (Vercel, Netlify, GitHub Pages, Lovable, etc.) and we'll embed it here so
          you can see your live app and request changes against it.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={onSetUrl}
            className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
          >
            Paste live URL
          </button>
          {hasGithub && (
            <button
              onClick={onDetect}
              disabled={detecting}
              className="inline-flex items-center gap-1 rounded border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              {detecting ? <Spinner className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {detecting ? "Detecting…" : "Try auto-detect"}
            </button>
          )}
        </div>
        <p className="mt-4 text-[11px] text-muted-foreground">
          Tip: your edits to files on the left are saved to the project and can be pushed back to GitHub
          with the button in the top-right.
        </p>
      </div>
    </div>
  );
}

function SitePreview({ project }: { project: Project }) {
  const [iframeFailed, setIframeFailed] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const siteUrl = project.siteUrl;
  const screenshotUrl = project.screenshotUrl;

  // If the iframe hasn't reported `load` within 6s, assume X-Frame-Options/CSP
  // blocked it and fall back to the screenshot.
  useEffect(() => {
    if (!siteUrl) return;
    const t = setTimeout(() => {
      if (!iframeLoaded) setIframeFailed(true);
    }, 6000);
    return () => clearTimeout(t);
  }, [siteUrl, iframeLoaded]);

  const showIframe = siteUrl && !iframeFailed;

  return (
    <div className="flex h-full w-full flex-col items-stretch bg-background">
      <div className="border-b border-border bg-[var(--color-panel)] px-3 py-1.5 text-[11px] text-muted-foreground">
        {siteUrl ? (
          <>
            {showIframe ? "Live preview of " : "Live screenshot of "}
            <a href={siteUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              {siteUrl}
            </a>
            {" — edit files on the left and the preview will switch to your changes."}
          </>
        ) : (
          "Live screenshot — edit files on the left and the preview will switch to your changes."
        )}
      </div>
      {showIframe ? (
        <iframe
          src={siteUrl}
          title={`Live preview of ${siteUrl}`}
          className="h-full w-full flex-1 border-0 bg-white"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          onLoad={() => setIframeLoaded(true)}
          onError={() => setIframeFailed(true)}
        />
      ) : screenshotUrl ? (
        <div className="flex flex-1 items-start justify-center overflow-auto bg-white p-4">
          <img
            src={screenshotUrl}
            alt={siteUrl ? `Screenshot of ${siteUrl}` : "Live site screenshot"}
            className="max-w-full rounded-md border border-border shadow-sm"
          />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
          No live preview available.
        </div>
      )}
    </div>
  );
}


function PreviewFrame({ doc, projectId, size }: { doc: string; projectId: string; size: "desktop" | "tablet" | "mobile" }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcdoc = doc;
  }, [doc]);

  async function capture() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const iframe = ref.current;
    const win = iframe?.contentWindow;
    const docEl = iframe?.contentDocument?.documentElement;
    if (!iframe || !win || !docEl) return;
    try {
      // Give the iframe a tick to paint after load
      await new Promise((r) => setTimeout(r, 300));
      const html2canvas = (await import("html2canvas-pro")).default;
      const canvas = await html2canvas(docEl, {
        backgroundColor: "#ffffff",
        width: docEl.scrollWidth,
        height: Math.min(docEl.scrollHeight, 900),
        windowWidth: docEl.scrollWidth,
        windowHeight: Math.min(docEl.scrollHeight, 900),
        scale: 0.5,
        logging: false,
      } as Parameters<typeof html2canvas>[1]);
      // Downscale to a reasonable thumbnail size
      const thumb = document.createElement("canvas");
      thumb.width = 400;
      thumb.height = 240;
      const ctx = thumb.getContext("2d")!;
      ctx.fillStyle = "#0a0a0b";
      ctx.fillRect(0, 0, 400, 240);
      const scale = Math.min(400 / canvas.width, 240 / canvas.height);
      const w = canvas.width * scale;
      const h = canvas.height * scale;
      ctx.drawImage(canvas, (400 - w) / 2, 0, w, h);
      setThumbnail(projectId, thumb.toDataURL("image/jpeg", 0.7));
    } catch (e) {
      // html2canvas can fail on some content (e.g. tainted images); ignore silently
      console.warn("Thumbnail capture failed", e);
    }
  }

  const widthClass = size === "desktop" ? "w-full" : size === "tablet" ? "w-[820px] max-w-full" : "w-[390px] max-w-full";

  return (
    <div className="flex h-full w-full justify-center overflow-auto bg-[#080a0f] p-4">
    <div className={`flex min-h-full ${widthClass} flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl shadow-black/50`}>
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-3 py-2 text-slate-500">
        <span className="h-2.5 w-2.5 rounded-full bg-red-400" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <div className="ml-2 flex-1 rounded-full bg-white px-3 py-1 text-[11px] text-slate-500">https://preview.swaybuilder.local</div>
      </div>
    <iframe
      ref={ref}
      onLoad={capture}
      title="Preview"
      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"
      className="min-h-[720px] flex-1 border-0 bg-white"
    />
    </div>
    </div>
  );
}

function ChatPane({
  messages,
  tasks,
  busy,
  mode,
  onRestore,
}: {
  messages: any[];
  tasks: Task[];
  busy: boolean;
  mode: "chat" | "build";
  onRestore: (id: string) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, busy]);

  const tasksByPrompt = useMemo(() => {
    const m = new Map<string, Task>();
    for (const t of tasks) m.set(t.prompt, t);
    return m;
  }, [tasks]);

  const latestTask = tasks.at(-1);
  const latestOps = latestTask?.fileOps ?? [];
  const buildSteps = [
    "Understanding project requirements",
    "Planning app structure",
    "Creating files",
    "Writing HTML/CSS/JS",
    "Building pages",
    "Applying responsive design",
    "Running checks",
    "Finalizing preview",
  ];

  return (
    <div className="flex-1 overflow-y-auto px-3 py-4">
      {mode === "build" && (busy || latestTask) && (
        <div className="mb-4 rounded-2xl border border-primary/25 bg-primary/5 p-3 shadow-xl shadow-primary/5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-foreground">Live build progress</div>
              <div className="text-[11px] text-muted-foreground">Watching SwayBuilder plan, write, and verify files.</div>
            </div>
            <span className={`rounded-full border px-2 py-1 text-[10px] ${latestTask?.status === "failed" ? "border-destructive/40 text-destructive" : latestTask?.status === "done" ? "border-emerald-500/40 text-emerald-400" : "border-primary/40 text-primary"}`}>
              {busy ? "Building" : latestTask?.status ?? "Ready"}
            </span>
          </div>
          <div className="space-y-2">
            {buildSteps.map((step, index) => {
              const activeIndex = busy ? Math.min(5, Math.max(1, latestOps.length + 1)) : buildSteps.length;
              const done = !busy || index < activeIndex;
              const active = busy && index === activeIndex;
              return (
                <div key={step} className="flex items-center gap-2 text-xs">
                  <span className={`grid h-5 w-5 place-items-center rounded-full border ${done ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" : active ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>
                    {active ? <Spinner className="h-3 w-3" /> : done ? "✓" : ""}
                  </span>
                  <span className={active ? "text-foreground" : "text-muted-foreground"}>{step}</span>
                </div>
              );
            })}
          </div>
          {latestOps.length > 0 && (
            <div className="mt-3 rounded-xl border border-border bg-background/70 p-2">
              <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">File activity</div>
              {latestOps.slice(0, 6).map((op, i) => (
                <div key={`${op.path}-${i}`} className="flex items-center gap-2 py-1 text-[11px]">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  <span className="truncate font-mono text-muted-foreground">{op.type === "write" ? "Updating" : "Removing"} {op.path}</span>
                  <span className="ml-auto rounded bg-accent px-1.5 py-0.5 text-[9px] text-foreground">Complete</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {messages.length === 0 && (
        <div className="rounded-2xl border border-border bg-background/55 px-4 py-5 text-sm text-muted-foreground">
          <div className="mb-2 font-medium text-foreground">Start by describing an app idea.</div>
          I’ll ask smart product questions in chat mode, then switch into build mode when you’re ready to generate the full workspace.
        </div>
      )}
      <div className="space-y-3">
        {messages.map((m: any) => (
          <div key={m.id} className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              {m.role === "user" ? "You" : "SwayBuilder"}
            </div>
            <div
              className={`prose-chat rounded-md border border-border px-3 py-2 text-sm ${
                m.role === "user" ? "bg-background" : "bg-[var(--color-panel)]"
              }`}
            >
              <ReactMarkdown>{m.content}</ReactMarkdown>
            </div>
            {m.role === "user" && tasksByPrompt.has(m.content) && (
              <TaskChip task={tasksByPrompt.get(m.content)!} onRestore={onRestore} />
            )}
          </div>
        ))}
        {busy && (
          <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 font-medium text-primary">
              <Spinner className="h-3 w-3" /> Building<span className="animate-pulse">…</span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <CircleCheck className="h-3 w-3 text-emerald-400" /> Request received
              </div>
              <div className="flex items-center gap-1.5">
                <Spinner className="h-3 w-3" /> Generating code changes and refreshing preview
              </div>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

function TaskChip({ task, onRestore }: { task: Task; onRestore: (id: string) => void }) {
  const color =
    task.status === "done"
      ? "border-emerald-500/30 text-emerald-400"
      : task.status === "failed"
        ? "border-destructive/40 text-destructive"
        : "border-border text-muted-foreground";
  const ops = task.fileOps?.length ?? 0;
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-md border bg-background/40 px-2 py-1 text-[10px] ${color}`}
    >
      <span className="font-medium">
        {task.status === "running" ? "Running" : task.status === "done" ? "Applied" : "Failed"}
      </span>
      {task.summary && (
        <span className="max-w-[200px] truncate text-muted-foreground/80">· {task.summary}</span>
      )}
      {task.status === "done" && (
        <>
          <span className="text-muted-foreground/60">
            · {ops} file{ops === 1 ? "" : "s"}
          </span>
          {task.diagnostics?.model && (
            <span className="max-w-[180px] truncate text-muted-foreground/60">
              · {task.diagnostics.fallbackUsed ? "fallback " : ""}{task.diagnostics.model}
            </span>
          )}
          <button
            onClick={() => onRestore(task.id)}
            className="ml-1 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            title="Restore project to this snapshot"
          >
            <RotateCcw className="h-2.5 w-2.5" />
          </button>
        </>
      )}
    </div>
  );
}
