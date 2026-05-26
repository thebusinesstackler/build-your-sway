import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import {
  Sparkles,
  Send,
  Loader2,
  FileCode2,
  Eye,
  Code2,
  RotateCcw,
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Files,
  Circle,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Monitor,
  Tablet,
  Download,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { addMessage, completeTask, failTask, restoreTask, startTask } from "@/lib/store";
import { useProject } from "@/lib/useProject";
import { generate } from "@/lib/generate";
import { composePreview } from "@/lib/preview";
import type { Task } from "@/lib/types";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";

export const Route = createFileRoute("/project/$id")({
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s.q === "string" ? s.q : undefined }),
  component: ProjectPage,
});

type Device = "desktop" | "tablet" | "mobile";
const DEVICE_WIDTHS: Record<Device, number | null> = {
  desktop: null,
  tablet: 768,
  mobile: 390,
};

function ProjectPage() {
  const { id } = Route.useParams();
  const { q } = useSearch({ from: "/project/$id" });
  const project = useProject(id);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"preview" | "code">("preview");
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [autoSent, setAutoSent] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [showFiles, setShowFiles] = useState(true);
  const [device, setDevice] = useState<Device>("desktop");
  const [lastError, setLastError] = useState<string | null>(null);

  const files = project?.files ?? {};
  const fileList = useMemo(() => Object.keys(files).sort(), [files]);

  useEffect(() => {
    if (!activeFile && fileList.length > 0) setActiveFile(fileList[0]);
    if (activeFile && !files[activeFile] && fileList.length > 0) setActiveFile(fileList[0]);
  }, [fileList, activeFile, files]);

  const previewDoc = useMemo(() => composePreview(files), [files]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy || !project) return;
    setInput("");
    setBusy(true);
    setLastError(null);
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
      const msg = e?.message || "Generation failed";
      failTask(project.id, task.id, msg);
      setLastError(msg);
    } finally {
      setBusy(false);
    }
  }

  // Auto-send initial prompt from home page
  useEffect(() => {
    if (!project || autoSent) return;
    if (q && project.messages.length === 0 && !busy) {
      setAutoSent(true);
      send(q);
    }
  }, [project, q, autoSent, busy]);

  // Keyboard shortcuts: Cmd/Ctrl+B toggle chat, Cmd/Ctrl+J toggle files
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === "b") {
        e.preventDefault();
        setShowChat((v) => !v);
      } else if (e.key === "j") {
        e.preventDefault();
        setShowFiles((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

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
        <Link to="/" className="ml-2 underline">
          Go home
        </Link>
      </div>
    );
  }

  const lastTask = project.tasks[project.tasks.length - 1];
  const deviceWidth = DEVICE_WIDTHS[device];

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-border bg-[var(--color-panel)] px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowChat((v) => !v)}
            className="grid h-7 w-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            title={showChat ? "Hide chat (⌘B)" : "Show chat (⌘B)"}
          >
            {showChat ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setShowFiles((v) => !v)}
            className="grid h-7 w-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            title={showFiles ? "Hide files (⌘J)" : "Show files (⌘J)"}
          >
            <Files className="h-4 w-4" />
          </button>
          <div className="mx-1 h-5 w-px bg-border" />
          <Link to="/" className="flex items-center gap-2">
            <div className="grid h-6 w-6 place-items-center rounded bg-primary text-primary-foreground">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-semibold">SwayBuilder</span>
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="max-w-[40ch] truncate text-sm">{project.name}</span>
        </div>
        <div className="flex items-center gap-1">
          {/* Device picker */}
          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            {(
              [
                ["desktop", Monitor],
                ["tablet", Tablet],
                ["mobile", Smartphone],
              ] as const
            ).map(([d, Icon]) => (
              <button
                key={d}
                onClick={() => setDevice(d)}
                className={`grid h-6 w-7 place-items-center rounded ${
                  device === d ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
                title={d}
              >
                <Icon className="h-3 w-3" />
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              const blob = new Blob([previewDoc], { type: "text/html" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${project.name.replace(/\s+/g, "-").toLowerCase()}.html`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="ml-1 inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            title="Download HTML"
          >
            <Download className="h-3 w-3" />
          </button>
          <button
            onClick={() => {
              const blob = new Blob([previewDoc], { type: "text/html" });
              window.open(URL.createObjectURL(blob), "_blank");
            }}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            title="Open in new tab"
          >
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex min-h-0 flex-1">
        <ResizablePanelGroup direction="horizontal" className="flex-1">
          {showChat && (
            <>
              <ResizablePanel defaultSize={26} minSize={18} maxSize={45}>
                <aside className="flex h-full flex-col bg-[var(--color-panel)]">
                  <ChatPane
                    messages={project.messages}
                    tasks={project.tasks}
                    busy={busy}
                    onRestore={(taskId) => restoreTask(project.id, taskId)}
                  />
                  <div className="border-t border-border p-3">
                    <div className="rounded-md border border-border bg-background transition focus-within:border-primary/50">
                      <textarea
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            send(input);
                          }
                        }}
                        placeholder={busy ? "Working…" : "Ask for a change…"}
                        disabled={busy}
                        className="w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60"
                        rows={2}
                      />
                      <div className="flex items-center justify-between px-2 pb-1.5">
                        <span className="text-[10px] text-muted-foreground">
                          ↵ send · ⇧↵ newline
                        </span>
                        <button
                          onClick={() => send(input)}
                          disabled={busy || !input.trim()}
                          className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
                        >
                          {busy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </aside>
              </ResizablePanel>
              <ResizableHandle />
            </>
          )}

          {showFiles && (
            <>
              <ResizablePanel defaultSize={26} minSize={15} maxSize={50} collapsible>
                <section className="flex h-full min-w-0 flex-col bg-[var(--color-panel)]">
                  <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span className="font-medium uppercase tracking-wide text-[10px]">Files</span>
                    <span className="ml-auto rounded bg-accent px-1.5 py-0.5 text-[10px] text-foreground">
                      {fileList.length}
                    </span>
                    <button
                      onClick={() => setShowFiles(false)}
                      className="ml-1 grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                      title="Hide files (⌘J)"
                    >
                      <PanelRightClose className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex min-h-0 flex-1">
                    <div className="w-36 shrink-0 overflow-y-auto border-r border-border py-1">
                      {fileList.length === 0 ? (
                        <div className="px-3 py-4 text-[11px] text-muted-foreground">No files yet</div>
                      ) : (
                        fileList.map((p) => (
                          <button
                            key={p}
                            onClick={() => setActiveFile(p)}
                            className={`block w-full truncate px-3 py-1 text-left font-mono text-[11px] ${
                              activeFile === p
                                ? "bg-accent text-foreground"
                                : "text-muted-foreground hover:bg-accent/50"
                            }`}
                            title={p}
                          >
                            {p}
                          </button>
                        ))
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      {activeFile && (
                        <div className="flex items-center justify-between border-b border-border px-3 py-1 text-[10px] text-muted-foreground">
                          <span className="truncate font-mono">{activeFile}</span>
                          <span>{(files[activeFile] || "").split("\n").length} lines</span>
                        </div>
                      )}
                      <pre className="flex-1 overflow-auto bg-background p-3 font-mono text-[11px] leading-relaxed text-foreground/90">
                        <code>{activeFile ? files[activeFile] : ""}</code>
                      </pre>
                    </div>
                  </div>
                </section>
              </ResizablePanel>
              <ResizableHandle />
            </>
          )}

          <ResizablePanel defaultSize={48} minSize={25}>
            <section className="flex h-full min-w-0 flex-col">
              <div className="flex items-center justify-between border-b border-border bg-[var(--color-panel)] px-3 py-2">
                <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs">
                  <button
                    onClick={() => setView("preview")}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${
                      view === "preview" ? "bg-accent text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    <Eye className="h-3 w-3" /> Preview
                  </button>
                  <button
                    onClick={() => setView("code")}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 ${
                      view === "code" ? "bg-accent text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    <Code2 className="h-3 w-3" /> HTML
                  </button>
                </div>
                {!showFiles && (
                  <button
                    onClick={() => setShowFiles(true)}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    title="Show files (⌘J)"
                  >
                    <PanelRightOpen className="h-3 w-3" /> Files
                  </button>
                )}
              </div>
              <div className="flex flex-1 items-center justify-center overflow-auto bg-[oklch(0.1_0.005_264)] p-2">
                {view === "preview" ? (
                  <div
                    className="h-full overflow-hidden rounded-md border border-border bg-white shadow-lg transition-all"
                    style={{
                      width: deviceWidth ? `${deviceWidth}px` : "100%",
                      maxWidth: "100%",
                    }}
                  >
                    <PreviewFrame doc={previewDoc} />
                  </div>
                ) : (
                  <pre className="h-full w-full overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] text-foreground/90">
                    <code>{previewDoc}</code>
                  </pre>
                )}
              </div>
            </section>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Status bar */}
      <footer className="flex items-center justify-between border-t border-border bg-[var(--color-panel)] px-3 py-1 text-[10px] text-muted-foreground">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            {busy ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
                <span className="text-foreground">Generating…</span>
              </>
            ) : lastError ? (
              <>
                <AlertCircle className="h-3 w-3 text-destructive" />
                <span className="text-destructive">Error</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                <span>Ready</span>
              </>
            )}
          </span>
          <span className="inline-flex items-center gap-1">
            <Circle className="h-2 w-2 fill-current" /> {fileList.length} files
          </span>
          <span>{project.messages.length} messages</span>
          <span>{project.tasks.length} tasks</span>
          {lastTask?.summary && (
            <span className="hidden truncate text-muted-foreground/80 md:inline max-w-[40ch]">
              · {lastTask.summary}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {lastError && <span className="truncate max-w-[40ch] text-destructive">{lastError}</span>}
          <span>{view === "preview" ? device : "html"}</span>
          <span>Updated {timeAgo(project.updatedAt)}</span>
        </div>
      </footer>
    </div>
  );
}

function timeAgo(t: number) {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function PreviewFrame({ doc }: { doc: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcdoc = doc;
  }, [doc]);
  return (
    <iframe
      ref={ref}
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
