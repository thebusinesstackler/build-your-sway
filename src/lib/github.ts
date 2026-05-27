import { nanoid } from "nanoid";
import type { Project } from "./types";

export interface ParsedRepo {
  owner: string;
  repo: string;
  branch?: string;
  subdir?: string;
}

export function parseGithubUrl(input: string): ParsedRepo | null {
  let url = (input || "").trim();
  if (!url) return null;

  // Strip wrapping quotes/angle brackets sometimes copied along
  url = url.replace(/^[<"'\s]+|[>"'\s]+$/g, "");

  // SSH form: git@github.com:owner/repo(.git)
  const ssh = url.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };

  // Shorthand: owner/repo (no protocol, no extra slashes)
  const short = url.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (short && !url.includes("://") && !/^github\.com/i.test(url)) {
    return { owner: short[1], repo: short[2] };
  }

  try {
    let normalized = url;
    if (!/^https?:\/\//i.test(normalized)) normalized = "https://" + normalized;
    const u = new URL(normalized);
    if (!/(^|\.)github\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, "");
    if (!owner || !repo) return null;
    let branch: string | undefined;
    let subdir: string | undefined;
    if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
      branch = parts[3];
      if (parts.length > 4) subdir = parts.slice(4).join("/");
    }
    return { owner, repo, branch, subdir };
  } catch {
    return null;
  }
}

// Skip binary/heavy files when importing
const TEXT_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "html", "htm", "css", "scss",
  "sass", "less", "md", "mdx", "txt", "yml", "yaml", "toml", "xml", "svg",
  "vue", "svelte", "astro", "py", "rb", "go", "rs", "java", "kt", "swift",
  "c", "h", "cpp", "hpp", "cs", "php", "sh", "bash", "zsh", "env", "gitignore",
  "prettierrc", "eslintrc", "lock", "map", "graphql", "gql", "sql", "csv",
  "ini", "conf", "config", "babelrc", "npmrc", "nvmrc", "editorconfig",
  "dockerfile", "dockerignore", "log", "patch", "diff", "lua", "dart",
  "ex", "exs", "erl", "scala", "clj", "fs", "ml", "vim", "el", "tex",
]);
const BINARY_SKIP_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tiff", "avif",
  "mp4", "mov", "webm", "mp3", "wav", "ogg", "flac",
  "zip", "tar", "gz", "rar", "7z", "pdf", "exe", "dll", "so", "dylib",
  "ttf", "otf", "woff", "woff2", "eot",
]);
const MAX_FILE_BYTES = 5_000_000; // 5MB per file
const MAX_TOTAL_FILES = 20000;

function isTextPath(path: string) {
  const name = path.split("/").pop() || "";
  // Always include dotfiles (.env, .gitignore, .npmrc, etc.) and extensionless
  // files (README, LICENSE, Dockerfile, Makefile, etc.).
  if (name.startsWith(".") || !name.includes(".")) return true;
  const ext = name.split(".").pop()!.toLowerCase();
  if (BINARY_SKIP_EXT.has(ext)) return false;
  // Default-accept everything else; oversized files are filtered by byte size.
  return TEXT_EXT.has(ext) || ext.length <= 8;
}

async function fetchWithRetry(url: string, attempts = 3): Promise<Response | null> {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
      // 403/429 = rate-limited; back off and retry
      if (r.status === 403 || r.status === 429 || r.status >= 500) {
        await new Promise((res) => setTimeout(res, 400 * (i + 1)));
        continue;
      }
      return null;
    } catch {
      await new Promise((res) => setTimeout(res, 400 * (i + 1)));
    }
  }
  return null;
}

export interface ImportProgress {
  total: number;
  loaded: number;
  current?: string;
}

export async function importGithubRepo(
  parsed: ParsedRepo,
  onProgress?: (p: ImportProgress) => void,
): Promise<{ files: Record<string, string>; branch: string }> {
  const { owner, repo } = parsed;
  let branch = parsed.branch;

  if (!branch) {
    const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`);
    if (!metaRes.ok) throw new Error(`Repo not found: ${owner}/${repo}`);
    const meta = await metaRes.json();
    branch = meta.default_branch as string;
  }

  const treeRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
  );
  if (!treeRes.ok) throw new Error(`Could not load tree for ${branch}`);
  const tree = await treeRes.json();
  if (tree.truncated) {
    console.warn("GitHub tree truncated — large repos may be incomplete");
  }

  let entries = (tree.tree as Array<{ path: string; type: string; size: number }>)
    .filter((e) => e.type === "blob")
    .filter((e) => isTextPath(e.path))
    .filter((e) => (e.size ?? 0) <= MAX_FILE_BYTES);

  if (parsed.subdir) {
    const prefix = parsed.subdir.replace(/\/$/, "") + "/";
    entries = entries
      .filter((e) => e.path.startsWith(prefix))
      .map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
  }

  entries = entries.slice(0, MAX_TOTAL_FILES);

  const files: Record<string, string> = {};
  let loaded = 0;
  const total = entries.length;
  onProgress?.({ total, loaded });

  // Limited concurrency with retries to avoid silently dropping files
  const concurrency = 8;
  let idx = 0;
  const failed: string[] = [];
  async function worker() {
    while (idx < entries.length) {
      const e = entries[idx++];
      const rawPath = parsed.subdir ? `${parsed.subdir}/${e.path}` : e.path;
      const r = await fetchWithRetry(
        `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rawPath}`,
      );
      if (r) {
        files[e.path] = await r.text();
      } else {
        failed.push(e.path);
      }
      loaded++;
      onProgress?.({ total, loaded, current: e.path });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (failed.length) {
    console.warn(`[github import] ${failed.length} files failed after retries`, failed.slice(0, 20));
  }

  return { files, branch: branch! };
}

export function projectFromRepo(
  parsed: ParsedRepo,
  files: Record<string, string>,
  branch: string,
): Project {
  const now = Date.now();
  return {
    id: nanoid(10),
    name: parsed.subdir ? `${parsed.repo}/${parsed.subdir}` : parsed.repo,
    description: `Imported from github.com/${parsed.owner}/${parsed.repo} (${branch})`,
    files,
    messages: [
      {
        id: nanoid(8),
        role: "system",
        content: `Imported ${Object.keys(files).length} files from github.com/${parsed.owner}/${parsed.repo}@${branch}`,
        createdAt: now,
      },
    ],
    tasks: [],
    createdAt: now,
    updatedAt: now,
  };
}
