import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const API = "https://api.github.com";

function githubHeaders(token: string) {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "lovable-app",
    Authorization: `Bearer ${token}`,
  };
}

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

    const refRes = await fetch(`${API}/repos/${owner}/${repo}/git/ref/heads/${baseBranch}`, { headers });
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

    const commitRes = await fetch(`${API}/repos/${owner}/${repo}/git/commits/${parentSha}`, { headers });
    const parentCommit = (await commitRes.json()) as { tree: { sha: string } };

    const entries = Object.entries(files);
    const blobs: Array<{ path: string; sha: string }> = [];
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
    await Promise.all(Array.from({ length: 8 }, () => worker()));

    const treeRes = await fetch(`${API}/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        base_tree: parentCommit.tree.sha,
        tree: blobs.map((b) => ({ path: b.path, mode: "100644", type: "blob", sha: b.sha })),
      }),
    });
    if (!treeRes.ok) throw new Error(`Tree failed: ${treeRes.status}`);
    const newTree = (await treeRes.json()) as { sha: string };

    const newCommitRes = await fetch(`${API}/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ message, tree: newTree.sha, parents: [parentSha] }),
    });
    if (!newCommitRes.ok) throw new Error(`Commit failed: ${newCommitRes.status}`);
    const newCommit = (await newCommitRes.json()) as { sha: string };

    const updateRes = await fetch(`${API}/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ sha: newCommit.sha, force: false }),
    });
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
