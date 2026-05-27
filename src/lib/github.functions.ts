import { createServerFn } from "@tanstack/react-start";

const API = "https://api.github.com";

function authHeaders() {
  const token = process.env.GITHUB_TOKEN;
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "lovable-app",
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

const BINARY_SKIP = new Set([
  "png","jpg","jpeg","gif","webp","ico","bmp","tiff","avif",
  "mp4","mov","webm","mp3","wav","ogg","flac",
  "zip","tar","gz","rar","7z","pdf","exe","dll","so","dylib",
  "ttf","otf","woff","woff2","eot",
]);
const MAX_FILE_BYTES = 5_000_000;
const MAX_TOTAL_FILES = 20000;

function isTextPath(p: string) {
  const name = p.split("/").pop() || "";
  if (name.startsWith(".") || !name.includes(".")) return true;
  const ext = name.split(".").pop()!.toLowerCase();
  return !BINARY_SKIP.has(ext);
}

export interface ImportInput {
  owner: string;
  repo: string;
  branch?: string;
  subdir?: string;
}

export const importRepoServer = createServerFn({ method: "POST" })
  .inputValidator((d: ImportInput) => d)
  .handler(async ({ data }) => {
    const { owner, repo } = data;
    let branch = data.branch;

    if (!branch) {
      const metaRes = await fetch(`${API}/repos/${owner}/${repo}`, { headers: authHeaders() });
      if (!metaRes.ok) throw new Error(`Repo not found: ${owner}/${repo} (${metaRes.status})`);
      const meta = (await metaRes.json()) as { default_branch: string };
      branch = meta.default_branch;
    }

    const treeRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
      { headers: authHeaders() },
    );
    if (!treeRes.ok) throw new Error(`Could not load tree for ${branch} (${treeRes.status})`);
    const tree = (await treeRes.json()) as {
      tree: Array<{ path: string; type: string; size: number; sha: string }>;
      truncated: boolean;
    };

    let entries = tree.tree
      .filter((e) => e.type === "blob")
      .filter((e) => isTextPath(e.path))
      .filter((e) => (e.size ?? 0) <= MAX_FILE_BYTES);

    if (data.subdir) {
      const prefix = data.subdir.replace(/\/$/, "") + "/";
      entries = entries
        .filter((e) => e.path.startsWith(prefix))
        .map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
    }
    entries = entries.slice(0, MAX_TOTAL_FILES);

    const files: Record<string, string> = {};
    const failed: string[] = [];
    const concurrency = 12;
    let idx = 0;

    async function fetchOne(path: string): Promise<string | null> {
      const rawPath = data.subdir ? `${data.subdir}/${path}` : path;
      const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rawPath}`;
      const headers: Record<string, string> = { "User-Agent": "lovable-app" };
      const token = process.env.GITHUB_TOKEN;
      if (token) headers.Authorization = `Bearer ${token}`;
      for (let i = 0; i < 3; i++) {
        try {
          const r = await fetch(url, { headers });
          if (r.ok) return await r.text();
          if (r.status === 403 || r.status === 429 || r.status >= 500) {
            await new Promise((res) => setTimeout(res, 300 * (i + 1)));
            continue;
          }
          return null;
        } catch {
          await new Promise((res) => setTimeout(res, 300 * (i + 1)));
        }
      }
      return null;
    }

    async function worker() {
      while (idx < entries.length) {
        const e = entries[idx++];
        const content = await fetchOne(e.path);
        if (content !== null) files[e.path] = content;
        else failed.push(e.path);
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return {
      files,
      branch,
      total: entries.length,
      loaded: Object.keys(files).length,
      failed: failed.length,
      truncated: tree.truncated,
      authed: !!process.env.GITHUB_TOKEN,
    };
  });

export interface PushInput {
  owner: string;
  repo: string;
  branch: string;
  message: string;
  files: Record<string, string>;
}

function b64(s: string) {
  // Handle UTF-8 safely
  if (typeof Buffer !== "undefined") return Buffer.from(s, "utf-8").toString("base64");
  return btoa(unescape(encodeURIComponent(s)));
}

export const pushRepoServer = createServerFn({ method: "POST" })
  .inputValidator((d: PushInput) => d)
  .handler(async ({ data }) => {
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error("GITHUB_TOKEN not configured");
    const { owner, repo, branch, message, files } = data;
    const headers = authHeaders();

    // 1. Get latest commit SHA on branch
    const refRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/ref/heads/${branch}`,
      { headers },
    );
    if (!refRes.ok) throw new Error(`Branch ${branch} not found (${refRes.status})`);
    const ref = (await refRes.json()) as { object: { sha: string } };
    const parentSha = ref.object.sha;

    const commitRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/commits/${parentSha}`,
      { headers },
    );
    const parentCommit = (await commitRes.json()) as { tree: { sha: string } };
    const baseTreeSha = parentCommit.tree.sha;

    // 2. Create blobs for each file
    const entries = Object.entries(files);
    const blobs: Array<{ path: string; sha: string }> = [];
    const concurrency = 8;
    let idx = 0;
    async function worker() {
      while (idx < entries.length) {
        const [path, content] = entries[idx++];
        const r = await fetch(`${API}/repos/${owner}/${repo}/git/blobs`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ content: b64(content), encoding: "base64" }),
        });
        if (!r.ok) throw new Error(`Blob failed for ${path}: ${r.status}`);
        const j = (await r.json()) as { sha: string };
        blobs.push({ path, sha: j.sha });
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    // 3. Build a new tree
    const treeRes = await fetch(`${API}/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: blobs.map((b) => ({
          path: b.path,
          mode: "100644",
          type: "blob",
          sha: b.sha,
        })),
      }),
    });
    if (!treeRes.ok) throw new Error(`Tree failed: ${treeRes.status}`);
    const newTree = (await treeRes.json()) as { sha: string };

    // 4. Create the commit
    const newCommitRes = await fetch(`${API}/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        tree: newTree.sha,
        parents: [parentSha],
      }),
    });
    if (!newCommitRes.ok) throw new Error(`Commit failed: ${newCommitRes.status}`);
    const newCommit = (await newCommitRes.json()) as { sha: string };

    // 5. Update branch ref
    const updateRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/refs/heads/${branch}`,
      {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      },
    );
    if (!updateRes.ok) throw new Error(`Ref update failed: ${updateRes.status}`);

    return {
      commit: newCommit.sha,
      filesPushed: blobs.length,
      url: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
    };
  });
