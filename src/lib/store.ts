import { nanoid } from "nanoid";
import type { ChatMessage, FileMap, FileOp, Project, Task } from "./types";

const INDEX_KEY = "sway:projects";
const projectKey = (id: string) => `sway:project:${id}`;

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

export function listProjects(): Project[] {
  if (!isBrowser()) return [];
  try {
    const ids: string[] = JSON.parse(localStorage.getItem(INDEX_KEY) || "[]");
    return ids
      .map((id) => getProject(id))
      .filter((p): p is Project => p !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function getProject(id: string): Project | null {
  if (!isBrowser()) return null;
  const raw = localStorage.getItem(projectKey(id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Project;
  } catch {
    return null;
  }
}

function writeProject(p: Project) {
  if (!isBrowser()) return;
  p.updatedAt = Date.now();
  localStorage.setItem(projectKey(p.id), JSON.stringify(p));
  const ids: string[] = JSON.parse(localStorage.getItem(INDEX_KEY) || "[]");
  if (!ids.includes(p.id)) {
    ids.push(p.id);
    localStorage.setItem(INDEX_KEY, JSON.stringify(ids));
  }
  emit();
}

export function createProject(name: string, description = ""): Project {
  const now = Date.now();
  const p: Project = {
    id: nanoid(10),
    name: name.trim() || "Untitled",
    description,
    files: {},
    messages: [],
    tasks: [],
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
  if (!isBrowser()) return;
  localStorage.removeItem(projectKey(id));
  const ids: string[] = JSON.parse(localStorage.getItem(INDEX_KEY) || "[]");
  localStorage.setItem(INDEX_KEY, JSON.stringify(ids.filter((x) => x !== id)));
  emit();
}

export function renameProject(id: string, name: string) {
  const p = getProject(id);
  if (!p) return;
  p.name = name;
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
  opts: { fileOps: FileOp[]; summary: string; assistantReply: string }
) {
  const p = getProject(id)!;
  const task = p.tasks.find((t) => t.id === taskId);
  if (!task) return;
  // Apply file ops
  const next: FileMap = { ...p.files };
  for (const op of opts.fileOps) {
    if (op.type === "write") next[op.path] = op.content;
    else delete next[op.path];
  }
  p.files = next;
  task.status = "done";
  task.summary = opts.summary;
  task.fileOps = opts.fileOps;
  task.filesAfter = next;
  // Append assistant message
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

export function restoreTask(id: string, taskId: string) {
  const p = getProject(id)!;
  const task = p.tasks.find((t) => t.id === taskId);
  if (!task) return;
  p.files = { ...(task.filesAfter ?? task.filesBefore) };
  writeProject(p);
}

export function setThumbnail(id: string, thumbnail: string) {
  const p = getProject(id);
  if (!p) return;
  p.thumbnail = thumbnail;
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
