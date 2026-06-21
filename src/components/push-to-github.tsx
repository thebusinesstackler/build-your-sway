import { useState } from "react";
import { Check, Github, Loader2 } from "lucide-react";
import { pushRepoServer } from "@/lib/github-push.functions";
import type { Project } from "@/lib/types";

export function PushToGithub({ project }: { project: Project }) {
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
