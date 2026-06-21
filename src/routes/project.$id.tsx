import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import {
  Sparkles,
  Send,
  Loader2,
  Eye,
  Code2,
  RotateCcw,
  ExternalLink,
  Github,
  Check,
  Download,
  Map,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
import {
  addMessage,
  completeTask,
  failTask,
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
import { getSitePreview, importRepoServer, pushRepoServer } from "@/lib/github.functions";
import { FileTree } from "@/components/file-tree";
import { CodeEditor } from "@/components/code-editor";
import { ConnectGithubButton } from "@/components/connect-github-button";
import type { Project, Task } from "@/lib/types";

export const Route = createFileRoute("/project/$id")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s.q === "string" ? s.q : undefined }),
  component: ProjectPage,
});

function ProjectPage() {
  const { id } = Route.useParams();
  const { q } = useSearch({ from: "/project/$id" });
  const project = useProject(id);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"preview" | "code" | "map" | "changes" | "logs">("preview");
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

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy || !project) return;
    setInput("");
    setBusy(true);
    addMessage(project.id, { role: "user", content: trimmed });
    const task = startTask(project.id, trimmed);
    try {
      const res = await generate({
        messages: project.messages,
        files: project.files,
        userMessage: trimmed,
      });
      completeTask(project.id, task.id, {
        fileOps: res.fileOps,
        summary: res.summary,
        assistantReply: res.reply,
      });
      if (res.fileOps.some((op) => op.type === "write" && op.path.endsWith(".html"))) {
        setView("preview");
      }
    } catch (e: any) {
      failTask(project.id, task.id, e?.message || "Generation failed");
    } finally {
      setBusy(false);
    }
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
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border bg-[var(--color-panel)] px-4 py-2">
        <Link to="/" className="flex items-center gap-2">
          <div className="grid h-6 w-6 place-items-center rounded bg-primary text-primary-foreground">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold">SwayBuilder</span>
          <span className="text-muted-foreground">/</span>
          <span className="max-w-[40ch] truncate text-sm">{project.name}</span>
        </Link>
        <div className="flex items-center gap-2">
          <ConnectGithubButton />
          {project.githubOwner && project.githubRepo && (
            <button
              onClick={reimport}
              disabled={reimporting}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
              title="Re-fetch files from GitHub"
            >
              {reimporting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
              {reimporting ? "Importing…" : "Reimport"}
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
            <ExternalLink className="h-3 w-3" /> Open
          </button>
        </div>
      </header>

      {project.envFilesFound && project.envFilesFound.length > 0 && (
        <div className="border-b border-border bg-amber-500/5 px-4 py-1.5 text-[11px] text-amber-300/90">
          Imported {project.envFilesFound.length} env file(s): <code className="font-mono">{project.envFilesFound.join(", ")}</code>.
          Real secrets are usually gitignored — paste them into <code className="font-mono">.env</code>.
        </div>
      )}

      <PanelGroup direction="horizontal" className="flex min-h-0 flex-1">
        <Panel defaultSize={22} minSize={15} maxSize={40} className="flex h-full min-h-0">
          <aside className="flex h-full min-h-0 w-full flex-col border-r border-border bg-[var(--color-panel)]">
            <ChatPane
              messages={project.messages}
              tasks={project.tasks}
              busy={busy}
              onRestore={(taskId) => restoreTask(project.id, taskId)}
            />
            <div className="border-t border-border p-3">
              <div className="rounded-md border border-border bg-background focus-within:border-primary/50">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
                  }}
                  placeholder={busy ? "Working…" : "Ask for a change…"}
                  disabled={busy}
                  className="w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60"
                  rows={2}
                />
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <span className="text-[10px] text-muted-foreground">↵ send · ⇧↵ newline</span>
                  <button
                    onClick={() => send(input)}
                    disabled={busy || !input.trim()}
                    className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </Panel>

        <PanelResizeHandle className="w-px bg-border hover:bg-primary/40 data-[resize-handle-state=drag]:bg-primary/60" />

        <Panel defaultSize={18} minSize={10} maxSize={40} collapsible collapsedSize={0} className="flex h-full min-h-0">
          <section className="flex h-full min-h-0 w-full flex-col bg-[var(--color-panel)] border-r border-border">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-[10px] uppercase tracking-wide text-muted-foreground">
              <span className="font-medium">Explorer</span>
              <span className="ml-auto rounded bg-accent px-1.5 py-0.5 text-foreground">{fileList.length}</span>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {fileList.length === 0 ? (
                <div className="space-y-2 px-3 py-4 text-[11px] text-muted-foreground">
                  <p>No files yet.</p>
                  {project.githubOwner && project.githubRepo && (
                    <button
                      onClick={reimport}
                      disabled={reimporting}
                      className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-50"
                    >
                      {reimporting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                      Import from GitHub
                    </button>
                  )}
                </div>
              ) : (
                <FileTree files={fileList} activePath={activeFile} onSelect={setActiveFile} />
              )}
            </div>
          </section>
        </Panel>

        <PanelResizeHandle className="w-px bg-border hover:bg-primary/40 data-[resize-handle-state=drag]:bg-primary/60" />

        <Panel defaultSize={60} minSize={30} className="flex h-full min-h-0">
          <section className="flex h-full min-h-0 w-full flex-col">
            <div className="flex items-center gap-1 border-b border-border bg-[var(--color-panel)] px-3 py-2">
              <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs">
                <button
                  onClick={() => setView("code")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "code" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  <Code2 className="h-3 w-3" /> Code
                </button>
                <button
                  onClick={() => setView("preview")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "preview" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  <Eye className="h-3 w-3" /> Preview
                </button>
                <button
                  onClick={() => setView("map")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${view === "map" ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  <Map className="h-3 w-3" /> Page map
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
                    {detectingSite ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
                    {detectingSite ? "Detecting…" : "Detect live URL"}
                  </button>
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

            {(view === "preview" || view === "map") && pageList.length > 0 && (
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
                        if (view === "map") return;
                        setView("preview");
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

            <div className="min-h-0 flex-1 overflow-hidden bg-background">
              {view === "preview" ? (
                project.siteUrl || project.screenshotUrl ? (
                  <SitePreview project={project} />
                ) : !previewable ? (
                  <NoPreviewHint
                    hasGithub={!!(project.githubOwner && project.githubRepo)}
                    onSetUrl={() => setShowUrlInput(true)}
                    onDetect={detectSite}
                    detecting={detectingSite}
                  />
                ) : (
                  <PreviewFrame doc={previewDoc} projectId={project.id} />
                )
              ) : view === "map" ? (
                <PageMap
                  files={files}
                  pages={pageList}
                  activePage={activePage}
                  onSelectPage={(path) => {
                    setActivePage(path);
                    setActiveFile(path);
                  }}
                />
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
            </div>
          </section>
        </Panel>
      </PanelGroup>
    </div>
  );
}

interface PageMapNode {
  path: string;
  title: string;
  x: number;
  y: number;
  links: string[];
}

function PageMap({
  files,
  pages,
  activePage,
  onSelectPage,
}: {
  files: Record<string, string>;
  pages: string[];
  activePage: string | null;
  onSelectPage: (path: string) => void;
}) {
  const { nodes, edges, width, height } = useMemo(() => buildPageMap(files, pages), [files, pages]);

  if (pages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        No HTML pages yet. Ask SwayBuilder to create multiple pages, then open Page map to see how they connect.
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto bg-[#08090d]">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-[var(--color-panel)]/95 px-4 py-2 text-xs backdrop-blur">
        <div>
          <div className="font-medium text-foreground">Visual page map</div>
          <div className="text-[11px] text-muted-foreground">
            {nodes.length} page{nodes.length === 1 ? "" : "s"} · {edges.length} detected link{edges.length === 1 ? "" : "s"}
          </div>
        </div>
        <div className="text-[11px] text-muted-foreground">
          Click a card to preview or edit that page.
        </div>
      </div>
      <div
        className="relative min-h-full"
        style={{
          width,
          height,
          backgroundImage: "radial-gradient(circle, rgba(148,163,184,.34) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <linearGradient id="page-map-line" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.65" />
            </linearGradient>
          </defs>
          {edges.map((edge) => {
            const midX = (edge.from.x + edge.to.x) / 2;
            const path = `M ${edge.from.x + 220} ${edge.from.y + 48} C ${midX} ${edge.from.y + 48}, ${midX} ${edge.to.y + 48}, ${edge.to.x} ${edge.to.y + 48}`;
            return (
              <path
                key={`${edge.from.path}->${edge.to.path}`}
                d={path}
                fill="none"
                stroke="url(#page-map-line)"
                strokeWidth="2"
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {nodes.map((node) => (
          <button
            key={node.path}
            onClick={() => onSelectPage(node.path)}
            className={`absolute w-[220px] rounded-xl border p-3 text-left shadow-2xl transition hover:-translate-y-0.5 hover:border-primary/70 ${
              activePage === node.path
                ? "border-primary/70 bg-primary/10 shadow-primary/20"
                : "border-border bg-[var(--color-panel)]/95 shadow-black/40"
            }`}
            style={{ left: node.x, top: node.y }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="grid h-5 w-5 place-items-center rounded bg-cyan-500/15 text-[10px] text-cyan-300">
                HTML
              </span>
              <span className="truncate text-sm font-semibold text-foreground">{node.title}</span>
            </div>
            <div className="truncate font-mono text-[11px] text-muted-foreground">{node.path}</div>
            <div className="mt-3 flex flex-wrap gap-1">
              {node.links.length === 0 ? (
                <span className="rounded bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">No local links</span>
              ) : (
                node.links.slice(0, 3).map((link) => (
                  <span key={link} className="max-w-full truncate rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                    → {link.replace(/^.*\//, "")}
                  </span>
                ))
              )}
              {node.links.length > 3 && (
                <span className="rounded bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  +{node.links.length - 3}
                </span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function buildPageMap(files: Record<string, string>, pages: string[]) {
  const pageSet = new Set(pages);
  const nodes: PageMapNode[] = pages.map((path, index) => {
    const depth = Math.min(path.split("/").length - 1, 4);
    const row = index % 6;
    const col = Math.floor(index / 6) + depth;
    const content = files[path] ?? "";
    const title =
      content.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ||
      path.replace(/^.*\//, "").replace(/\.html$/, "") ||
      "index";
    const links = extractPageLinks(content, path, pageSet);
    return {
      path,
      title,
      x: 80 + col * 300,
      y: 80 + row * 150 + (col % 2) * 42,
      links,
    };
  });
  const byPath = new Map(nodes.map((node) => [node.path, node]));
  const edges = nodes.flatMap((from) =>
    from.links
      .map((link) => {
        const to = byPath.get(link);
        return to ? { from, to } : null;
      })
      .filter(Boolean) as Array<{ from: PageMapNode; to: PageMapNode }>,
  );
  const width = Math.max(900, ...nodes.map((node) => node.x + 320));
  const height = Math.max(650, ...nodes.map((node) => node.y + 220));
  return { nodes, edges, width, height };
}

function extractPageLinks(content: string, fromPath: string, pageSet: Set<string>) {
  const links = new Set<string>();
  const linkRe = /<a\b[^>]*\shref=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(content))) {
    const normalized = normalizePageHref(match[1], fromPath, pageSet);
    if (normalized) links.add(normalized);
  }
  return Array.from(links);
}

function normalizePageHref(href: string, fromPath: string, pageSet: Set<string>) {
  if (!href || /^(https?:|mailto:|tel:|#|javascript:)/i.test(href)) return null;
  const withoutHash = href.split("#")[0].split("?")[0].replace(/^\//, "");
  if (!withoutHash) return null;
  const fromDir = fromPath.includes("/") ? fromPath.split("/").slice(0, -1).join("/") : "";
  const candidates = [
    withoutHash,
    withoutHash.endsWith("/") ? `${withoutHash}index.html` : `${withoutHash}/index.html`,
    withoutHash.endsWith(".html") ? withoutHash : `${withoutHash}.html`,
    fromDir ? `${fromDir}/${withoutHash}` : withoutHash,
    fromDir && !withoutHash.endsWith(".html") ? `${fromDir}/${withoutHash}.html` : "",
  ].filter(Boolean);
  return candidates.find((candidate) => pageSet.has(candidate)) ?? null;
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
            Required server env: OPENAI_API_KEY<br />
            Optional: OPENAI_MODEL, OPENAI_BASE_URL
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
              {detecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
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


function PreviewFrame({ doc, projectId }: { doc: string; projectId: string }) {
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

  return (
    <iframe
      ref={ref}
      onLoad={capture}
      title="Preview"
      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"
      className="h-full w-full border-0 bg-white"
    />
  );
}

function ChatPane({
  messages,
  tasks,
  busy,
  onRestore,
}: {
  messages: any[];
  tasks: Task[];
  busy: boolean;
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

  return (
    <div className="flex-1 overflow-y-auto px-3 py-4">
      {messages.length === 0 && (
        <div className="px-2 py-8 text-center text-xs text-muted-foreground">
          {busy ? "Cooking up your first version…" : "Send a message to start building."}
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
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Generating…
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

function PushToGithub({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "pushing" | "done" | "error">("idle");
  const [error, setError] = useState<string>("");
  const [result, setResult] = useState<{ url: string; filesPushed: number; pullRequestUrl?: string | null } | null>(null);

  // Try to parse the source repo from the import description
  const match = project.description?.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i);
  const [owner, setOwner] = useState(match?.[1] ?? "");
  const [repo, setRepo] = useState(match?.[2] ?? "");
  const [baseBranch, setBaseBranch] = useState("main");
  const [branch, setBranch] = useState(() => `swaybuilder/${project.id}`);
  const [message, setMessage] = useState(`Update from SwayBuilder`);
  const [openPullRequest, setOpenPullRequest] = useState(true);

  async function push() {
    setStatus("pushing");
    setError("");
    try {
      const r = await pushRepoServer({
        data: { owner, repo, baseBranch, branch, message, files: project.files, openPullRequest },
      });
      setResult({ url: r.url, filesPushed: r.filesPushed, pullRequestUrl: r.pullRequestUrl });
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <Github className="h-3 w-3" /> Push to GitHub
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-80 rounded border border-border bg-[var(--color-panel)] p-3 shadow-lg">
          <div className="mb-2 text-xs font-medium">Push {Object.keys(project.files).length} files</div>
          <div className="space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="owner"
                className="rounded border border-border bg-background px-2 py-1"
              />
              <input
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="repo"
                className="rounded border border-border bg-background px-2 py-1"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                placeholder="base branch"
                className="rounded border border-border bg-background px-2 py-1"
              />
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="working branch"
                className="rounded border border-border bg-background px-2 py-1"
              />
            </div>
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="commit message"
              className="w-full rounded border border-border bg-background px-2 py-1"
            />
            <label className="flex items-start gap-2 rounded border border-border bg-background p-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={openPullRequest}
                onChange={(e) => setOpenPullRequest(e.target.checked)}
                className="mt-0.5"
              />
              <span>Create a working branch and open a pull request instead of pushing directly to the base branch.</span>
            </label>
            <button
              onClick={push}
              disabled={status === "pushing" || !owner || !repo}
              className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-2 py-1.5 text-primary-foreground disabled:opacity-50"
            >
              {status === "pushing" ? (
                <><Loader2 className="h-3 w-3 animate-spin" /> Pushing…</>
              ) : status === "done" ? (
                <><Check className="h-3 w-3" /> Pushed</>
              ) : (
                <>Commit & PR</>
              )}
            </button>
            {status === "error" && (
              <div className="text-destructive">{error}</div>
            )}
            {status === "done" && result && (
              <div className="space-y-1">
                {result.pullRequestUrl && (
                  <a href={result.pullRequestUrl} target="_blank" rel="noreferrer" className="block truncate text-primary hover:underline">
                    View pull request →
                  </a>
                )}
                <a href={result.url} target="_blank" rel="noreferrer" className="block truncate text-primary hover:underline">
                  View commit ({result.filesPushed} files) →
                </a>
              </div>
            )}
            <div className="text-muted-foreground">
              Requires write access on the token to <code>{owner}/{repo}</code>.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
