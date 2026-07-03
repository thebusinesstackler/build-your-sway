import { nanoid } from "nanoid";
import type { BrandKit, BuildBrief, ChatMessage, FileMap, FileOp, GenerationDiagnostics, Project, Task } from "./types";
import { idbDelete, idbGetAll, idbPut } from "./idb";

// Storage strategy:
// - All reads are synchronous from an in-memory Map (keeps existing call sites).
// - Writes update the Map + emit immediately, then persist to IndexedDB async.
// - On first import, we hydrate from IndexedDB and migrate any pre-existing
//   localStorage projects (one-time) so users don't lose data.

const LS_INDEX_KEY = "sway:projects";
const LS_PROJECT_KEY = (id: string) => `sway:project:${id}`;
const LS_MIGRATED_FLAG = "sway:idb-migrated";

const cache = new Map<string, Project>();

type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit() {
  for (const fn of listeners) fn();
}

function isBrowser() {
  return typeof window !== "undefined";
}

// ---------- Hydration + migration ----------

let hydratePromise: Promise<void> | null = null;

function migrateFromLocalStorage(): Project[] {
  if (!isBrowser()) return [];
  if (localStorage.getItem(LS_MIGRATED_FLAG) === "1") return [];
  const migrated: Project[] = [];
  try {
    const ids: string[] = JSON.parse(localStorage.getItem(LS_INDEX_KEY) || "[]");
    for (const id of ids) {
      const raw = localStorage.getItem(LS_PROJECT_KEY(id));
      if (!raw) continue;
      try {
        migrated.push(JSON.parse(raw) as Project);
      } catch {
        // skip malformed
      }
    }
  } catch {
    // ignore
  }
  return migrated;
}

function finalizeMigration(migrated: Project[]) {
  if (!isBrowser()) return;
  try {
    // Best-effort cleanup of old localStorage entries to free quota.
    const ids: string[] = JSON.parse(localStorage.getItem(LS_INDEX_KEY) || "[]");
    for (const id of ids) localStorage.removeItem(LS_PROJECT_KEY(id));
    localStorage.removeItem(LS_INDEX_KEY);
    localStorage.setItem(LS_MIGRATED_FLAG, "1");
  } catch {
    // ignore quota errors during cleanup
  }
  // Push migrated projects into IDB
  for (const p of migrated) void idbPut(p);
}

export function hydrate(): Promise<void> {
  if (!isBrowser()) return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const stored = await idbGetAll<Project>();
      for (const p of stored) cache.set(p.id, p);
      const migrated = migrateFromLocalStorage();
      if (migrated.length) {
        for (const p of migrated) {
          if (!cache.has(p.id)) cache.set(p.id, p);
        }
        finalizeMigration(migrated);
      }
      emit();
    } catch (e) {
      console.error("[store] hydrate failed", e);
    }
  })();
  return hydratePromise;
}

// Kick off hydration eagerly on the client.
if (isBrowser()) void hydrate();

// ---------- Reads (sync, from cache) ----------

export function listProjects(): Project[] {
  return Array.from(cache.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getProject(id: string): Project | null {
  return cache.get(id) ?? null;
}

function isSafeProjectPath(path: string) {
  return Boolean(path) &&
    !path.startsWith("/") &&
    !/^[a-z]:/i.test(path) &&
    !path.includes("\\") &&
    !path.split("/").some((part) => part === ".." || part === "");
}

// ---------- Writes ----------

function sanitizeProjectFiles(p: Project) {
  p.files = Object.fromEntries(Object.entries(p.files).filter(([path]) => isSafeProjectPath(path)));
}

function writeProject(p: Project) {
  sanitizeProjectFiles(p);
  p.updatedAt = Date.now();
  cache.set(p.id, p);
  emit();
  // Persist asynchronously; surface errors to the console.
  void idbPut(p).catch((e) => console.error("[store] idbPut failed", e));
}

export function createProject(name: string, description = "", buildBrief?: BuildBrief): Project {
  const now = Date.now();
  const p: Project = {
    id: nanoid(10),
    name: name.trim() || "Untitled",
    description,
    files: {},
    messages: [],
    tasks: [],
    buildBrief,
    createdAt: now,
    updatedAt: now,
  };
  writeProject(p);
  return p;
}

export function saveProject(p: Project) {
  writeProject(p);
}

export function deleteProject(id: string) {
  cache.delete(id);
  emit();
  void idbDelete(id).catch((e) => console.error("[store] idbDelete failed", e));
}

export function renameProject(id: string, name: string) {
  const p = getProject(id);
  if (!p) return;
  p.name = name;
  writeProject(p);
}

export function saveFile(id: string, path: string, content: string) {
  const p = getProject(id);
  if (!p) return;
  if (!isSafeProjectPath(path)) return;
  p.files = { ...p.files, [path]: content };
  writeProject(p);
}

export function addMessage(id: string, msg: Omit<ChatMessage, "id" | "createdAt">) {
  const p = getProject(id);
  if (!p) return null;
  const m: ChatMessage = { ...msg, id: nanoid(8), createdAt: Date.now() };
  p.messages.push(m);
  writeProject(p);
  return m;
}

export function startTask(id: string, prompt: string): Task {
  const p = getProject(id)!;
  const t: Task = {
    id: nanoid(8),
    prompt,
    status: "running",
    filesBefore: { ...p.files },
    createdAt: Date.now(),
  };
  p.tasks.push(t);
  writeProject(p);
  return t;
}

export function completeTask(
  id: string,
  taskId: string,
  opts: { fileOps: FileOp[]; summary: string; assistantReply: string; brandKit?: BrandKit; diagnostics?: GenerationDiagnostics },
) {
  const p = getProject(id)!;
  const task = p.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const next: FileMap = { ...p.files };
  for (const op of opts.fileOps) {
    if (!isSafeProjectPath(op.path)) continue;
    if (op.type === "write") next[op.path] = op.content;
    else delete next[op.path];
  }
  p.files = next;
  task.status = "done";
  task.summary = opts.summary;
  task.fileOps = opts.fileOps;
  task.diagnostics = opts.diagnostics;
  task.filesAfter = next;
  if (opts.brandKit) p.brandKit = opts.brandKit;
  p.messages.push({
    id: nanoid(8),
    role: "assistant",
    content: opts.assistantReply,
    createdAt: Date.now(),
  });
  writeProject(p);
}

export function failTask(id: string, taskId: string, error: string) {
  const p = getProject(id)!;
  const task = p.tasks.find((t) => t.id === taskId);
  if (!task) return;
  task.status = "failed";
  task.error = error;
  p.messages.push({
    id: nanoid(8),
    role: "assistant",
    content: `⚠️ ${error}`,
    createdAt: Date.now(),
  });
  writeProject(p);
}

export function failStaleRunningTasks(id: string, maxAgeMs: number) {
  const p = getProject(id);
  if (!p) return false;
  const now = Date.now();
  const stale = p.tasks.filter((t) => t.status === "running" && now - t.createdAt > maxAgeMs);
  if (stale.length === 0) return false;

  for (const task of stale) {
    task.status = "failed";
    task.error = "Generation was interrupted. Please try again with a smaller request.";
  }
  p.messages.push({
    id: nanoid(8),
    role: "assistant",
    content:
      "⚠️ A previous build was interrupted, so I cleared the stuck running state. Please try again with a smaller request.",
    createdAt: now,
  });
  writeProject(p);
  return true;
}

export function restoreTask(id: string, taskId: string) {
  const p = getProject(id)!;
  const task = p.tasks.find((t) => t.id === taskId);
  if (!task) return;
  p.files = { ...(task.filesAfter ?? task.filesBefore) };
  writeProject(p);
}

export function setSitePreview(id: string, siteUrl: string | null, screenshotUrl: string | null) {
  const p = getProject(id);
  if (!p) return;
  if (siteUrl) p.siteUrl = siteUrl;
  if (screenshotUrl) {
    p.screenshotUrl = screenshotUrl;
    p.thumbnail = screenshotUrl;
  }
  writeProject(p);
}
