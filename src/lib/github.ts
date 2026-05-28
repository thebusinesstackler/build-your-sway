import { nanoid } from "nanoid";
import type { Project } from "./types";
import { importRepoServer } from "./github.functions";

export interface ParsedRepo {
  owner: string;
  repo: string;
  branch?: string;
  subdir?: string;
}

export function parseGithubUrl(input: string): ParsedRepo | null {
  let url = (input || "").trim();
  if (!url) return null;
  url = url.replace(/^[<"'\s]+|[>"'\s]+$/g, "");

  const ssh = url.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };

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

export interface ImportProgress {
  total: number;
  loaded: number;
  current?: string;
}

export async function importGithubRepo(
  parsed: ParsedRepo,
  onProgress?: (p: ImportProgress) => void,
): Promise<{ files: Record<string, string>; branch: string; envFilesFound: string[] }> {
  onProgress?.({ total: 0, loaded: 0, current: "Contacting GitHub…" });
  const res = await importRepoServer({
    data: {
      owner: parsed.owner,
      repo: parsed.repo,
      branch: parsed.branch,
      subdir: parsed.subdir,
    },
  });
  onProgress?.({ total: res.total, loaded: res.loaded });
  if (res.failed) console.warn(`[github import] ${res.failed} files failed after retries`);
  if (res.truncated) console.warn("[github import] tree truncated by GitHub (very large repo)");
  return { files: res.files, branch: res.branch, envFilesFound: res.envFilesFound };
}


export function projectFromRepo(
  parsed: ParsedRepo,
  files: Record<string, string>,
  branch: string,
  envFilesFound: string[] = [],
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
    githubOwner: parsed.owner,
    githubRepo: parsed.repo,
    envFilesFound,
    createdAt: now,
    updatedAt: now,
  };
}
