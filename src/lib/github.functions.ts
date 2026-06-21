import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const API = "https://api.github.com";

function authHeaders() {
  const token = process.env.GITHUB_TOKEN;
  return githubHeaders(token);
}

function githubHeaders(token?: string | null) {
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

const ENV_RE = /(^|\/)\.env(\..+)?$/;

function isTextPath(p: string) {
  if (ENV_RE.test(p)) return true;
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
      for (let i = 0; i < 4; i++) {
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
        try {
          const content = await fetchOne(e.path);
          if (content !== null) files[e.path] = content;
          else failed.push(e.path);
        } catch {
          failed.push(e.path);
        }
      }
    }
    await Promise.allSettled(Array.from({ length: concurrency }, () => worker()));

    const envFilesFound = Object.keys(files).filter((p) => ENV_RE.test(p));

    return {
      files,
      branch,
      total: entries.length,
      loaded: Object.keys(files).length,
      failed: failed.length,
      truncated: tree.truncated,
      authed: !!process.env.GITHUB_TOKEN,
      envFilesFound,
    };
  });

export interface PushInput {
  owner: string;
  repo: string;
  branch: string;
  baseBranch?: string;
  message: string;
  files: Record<string, string>;
  openPullRequest?: boolean;
}

function b64(s: string) {
  if (typeof Buffer !== "undefined") return Buffer.from(s, "utf-8").toString("base64");
  return btoa(unescape(encodeURIComponent(s)));
}

export const pushRepoServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: PushInput) => d)
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: connection, error: connectionError } = await supabase
      .from("github_connections")
      .select("access_token")
      .maybeSingle();
    if (connectionError) throw new Error(connectionError.message);
    const token = connection?.access_token ?? process.env.GITHUB_TOKEN;
    if (!token) throw new Error("Connect GitHub before pushing changes");
    const { owner, repo, branch, message, files } = data;
    const baseBranch = data.baseBranch || "main";
    const headers = githubHeaders(token);

    const refRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/ref/heads/${baseBranch}`,
      { headers },
    );
    if (!refRes.ok) throw new Error(`Base branch ${baseBranch} not found (${refRes.status})`);
    const baseRef = (await refRes.json()) as { object: { sha: string } };
    let parentSha = baseRef.object.sha;

    if (branch !== baseBranch) {
      const branchRefRes = await fetch(`${API}/repos/${owner}/${repo}/git/ref/heads/${branch}`, { headers });
      if (branchRefRes.status === 404) {
        const createBranchRes = await fetch(`${API}/repos/${owner}/${repo}/git/refs`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: parentSha }),
        });
        if (!createBranchRes.ok) throw new Error(`Could not create branch ${branch}: ${createBranchRes.status}`);
      } else if (!branchRefRes.ok) {
        throw new Error(`Could not check branch ${branch}: ${branchRefRes.status}`);
      } else {
        const branchRef = (await branchRefRes.json()) as { object: { sha: string } };
        parentSha = branchRef.object.sha;
      }
    }

    const commitRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/commits/${parentSha}`,
      { headers },
    );
    const parentCommit = (await commitRes.json()) as { tree: { sha: string } };
    const baseTreeSha = parentCommit.tree.sha;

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

    const updateRes = await fetch(
      `${API}/repos/${owner}/${repo}/git/refs/heads/${branch}`,
      {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      },
    );
    if (!updateRes.ok) throw new Error(`Ref update failed: ${updateRes.status}`);

    let pullRequestUrl: string | null = null;
    if (data.openPullRequest && branch !== baseBranch) {
      const prRes = await fetch(`${API}/repos/${owner}/${repo}/pulls`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: message,
          head: branch,
          base: baseBranch,
          body: "Created by SwayBuilder after applying AI-assisted website changes.",
        }),
      });
      if (prRes.ok) {
        const pr = (await prRes.json()) as { html_url: string };
        pullRequestUrl = pr.html_url;
      } else if (prRes.status !== 422) {
        throw new Error(`Pull request failed: ${prRes.status}`);
      }
    }

    return {
      commit: newCommit.sha,
      filesPushed: blobs.length,
      url: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
      pullRequestUrl,
    };
  });

export interface SitePreviewInput {
  owner: string;
  repo: string;
}

async function tryFetchText(url: string, headers: Record<string, string>) {
  try {
    const r = await fetch(url, { headers });
    if (r.ok) return await r.text();
  } catch { /* ignore */ }
  return null;
}

async function urlIsLive(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "GET", redirect: "follow" });
    return r.ok;
  } catch {
    return false;
  }
}

export const getSitePreview = createServerFn({ method: "POST" })
  .inputValidator((d: SitePreviewInput) => d)
  .handler(async ({ data }) => {
    const { owner, repo } = data;
    const headers = authHeaders();

    // 1. Repo metadata: homepage field
    const candidates: string[] = [];
    const metaRes = await fetch(`${API}/repos/${owner}/${repo}`, { headers });
    let defaultBranch = "main";
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as { default_branch: string; homepage?: string };
      defaultBranch = meta.default_branch || "main";
      if (meta.homepage && /^https?:\/\//i.test(meta.homepage)) candidates.push(meta.homepage);
    }

    // 2. package.json#homepage
    const rawHeaders: Record<string, string> = { "User-Agent": "lovable-app" };
    const token = process.env.GITHUB_TOKEN;
    if (token) rawHeaders.Authorization = `Bearer ${token}`;
    const pkg = await tryFetchText(
      `https://raw.githubusercontent.com/${owner}/${repo}/${defaultBranch}/package.json`,
      rawHeaders,
    );
    if (pkg) {
      try {
        const j = JSON.parse(pkg);
        if (j.homepage && /^https?:\/\//i.test(j.homepage)) candidates.push(j.homepage);
      } catch { /* ignore */ }
    }

    // 3. GitHub Pages default
    candidates.push(`https://${owner}.github.io/${repo}/`);

    // Pick first live one
    let siteUrl: string | null = null;
    for (const u of candidates) {
      if (await urlIsLive(u)) { siteUrl = u; break; }
    }

    if (!siteUrl) {
      return { siteUrl: null, screenshotUrl: null as string | null };
    }

    // Screenshot via microlink (no key needed for low volumes)
    const shotApi = `https://api.microlink.io/?url=${encodeURIComponent(siteUrl)}&screenshot=true&meta=false&embed=screenshot.url`;
    // Microlink returns a redirect to the actual image; we just return the API URL
    // which the browser <img> can resolve directly.
    return { siteUrl, screenshotUrl: shotApi };
  });
