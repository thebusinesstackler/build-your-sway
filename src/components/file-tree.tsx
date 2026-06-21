import { useMemo, useState } from "react";
import { ChevronRight, ChevronDown, FileCode2, Folder, FolderOpen } from "lucide-react";
import type { Task } from "@/lib/types";

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildTree(paths: string[]): TreeNode {
  const root: TreeNode = { name: "", path: "", isDir: true, children: [] };
  for (const p of paths) {
    const parts = p.split("/");
    let cur = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const isLast = i === parts.length - 1;
      const pathSoFar = parts.slice(0, i + 1).join("/");
      let next = cur.children.find((c) => c.name === name);
      if (!next) {
        next = { name, path: pathSoFar, isDir: !isLast, children: [] };
        cur.children.push(next);
      }
      cur = next;
    }
  }
  function sort(node: TreeNode) {
    node.children.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    node.children.forEach(sort);
  }
  sort(root);
  return root;
}

export function FileTree({
  files,
  activePath,
  onSelect,
  tasks = [],
}: {
  files: string[];
  activePath: string | null;
  onSelect: (path: string) => void;
  tasks?: Task[];
}) {
  const tree = useMemo(() => buildTree(files), [files]);
  const statusByPath = useMemo(() => {
    const map = new Map<string, "New" | "Modified" | "Writing" | "Complete">();
    for (const task of tasks) {
      for (const op of task.fileOps ?? []) {
        if (op.type !== "write") continue;
        if (!map.has(op.path)) map.set(op.path, task.filesBefore[op.path] ? "Modified" : "New");
      }
      if (task.status === "running") {
        for (const path of Object.keys(task.filesBefore)) map.set(path, "Writing");
      }
    }
    return map;
  }, [tasks]);
  return (
    <div className="select-none text-[12px]">
      {tree.children.map((c) => (
        <Node key={c.path} node={c} depth={0} activePath={activePath} onSelect={onSelect} statusByPath={statusByPath} />
      ))}
    </div>
  );
}

function Node({
  node,
  depth,
  activePath,
  onSelect,
  statusByPath,
}: {
  node: TreeNode;
  depth: number;
  activePath: string | null;
  onSelect: (path: string) => void;
  statusByPath: Map<string, "New" | "Modified" | "Writing" | "Complete">;
}) {
  const [open, setOpen] = useState(depth < 1);
  const pad = { paddingLeft: 8 + depth * 12 };
  if (node.isDir) {
    return (
      <div>
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-1 py-0.5 text-left text-muted-foreground hover:bg-accent/50 hover:text-foreground"
          style={pad}
        >
          {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
          {open ? <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500/80" /> : <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children.map((c) => (
          <Node key={c.path} node={c} depth={depth + 1} activePath={activePath} onSelect={onSelect} statusByPath={statusByPath} />
        ))}
      </div>
    );
  }
  const active = activePath === node.path;
  const status = statusByPath.get(node.path);
  const statusClass = status === "New" ? "bg-emerald-500/10 text-emerald-400" : status === "Modified" ? "bg-sky-500/10 text-sky-300" : status === "Writing" ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground";
  return (
    <button
      onClick={() => onSelect(node.path)}
      title={node.path}
      className={`flex w-full items-center gap-1.5 py-0.5 text-left ${
        active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
      }`}
      style={pad}
    >
      <span className="w-3" />
      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400/70" />
      <span className="truncate">{node.name}</span>
      {status && <span className={`ml-auto mr-2 rounded px-1.5 py-0.5 text-[9px] ${statusClass}`}>{status}</span>}
    </button>
  );
}
