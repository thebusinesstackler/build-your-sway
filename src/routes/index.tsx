import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Sparkles, Clock, Github } from "lucide-react";
import { createProject, saveProject, setSitePreview } from "@/lib/store";
import { useProjects } from "@/lib/useProject";
import { parseGithubUrl, importGithubRepo, projectFromRepo } from "@/lib/github";
import { getSitePreview } from "@/lib/github.functions";
import type { BuildBrief } from "@/lib/types";


export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const projects = useProjects();
  const [prompt, setPrompt] = useState("");
  const [ghUrl, setGhUrl] = useState("");
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghProgress, setGhProgress] = useState<{ loaded: number; total: number } | null>(null);
  const vibe = "Distinctive, polished, conversion-focused, and matched to the user's prompt";

  function buildPrompt(text: string, brief: BuildBrief) {
    return [
      text,
      "",
      "Create a polished website that follows the user's request exactly. Infer the business, audience, and visual direction from the prompt instead of forcing a preset product category.",
      brief.vibe ? `- Visual guidance: ${brief.vibe}` : null,
      "- Ask through the generated UX only when information is truly missing; otherwise make tasteful, clearly reversible assumptions.",
      "- Prioritize a polished first impression, strong hero copy, persuasive sections, responsive design, and clear calls to action.",
    ].filter(Boolean).join("\n");
  }

  function start() {
    const text = prompt.trim();
    if (!text) return;
    const brief: BuildBrief = {
      vibe,
      siteType: inferSiteType(text),
    };
    const enhancedPrompt = buildPrompt(text, brief);
    const nameSource = inferProjectName(text);
    const name = nameSource.length > 40 ? nameSource.slice(0, 40) + "…" : nameSource;
    const p = createProject(name, enhancedPrompt, brief);
    navigate({ to: "/project/$id", params: { id: p.id }, search: { q: enhancedPrompt } });
  }

  async function importRepo() {
    setGhError(null);
    const parsed = parseGithubUrl(ghUrl);
    if (!parsed) {
      setGhError("Enter a GitHub URL like https://github.com/owner/repo");
      return;
    }
    setGhBusy(true);
    setGhProgress({ loaded: 0, total: 0 });
    try {
      const { files, branch, envFilesFound } = await importGithubRepo(parsed, (p) =>
        setGhProgress({ loaded: p.loaded, total: p.total }),
      );
      if (Object.keys(files).length === 0) {
        throw new Error("No importable text files found in this repo.");
      }
      const project = projectFromRepo(parsed, files, branch, envFilesFound);
      saveProject(project);
      // Fire-and-forget: discover the live site and attach a screenshot thumbnail.
      getSitePreview({ data: { owner: parsed.owner, repo: parsed.repo } })
        .then((r) => setSitePreview(project.id, r.siteUrl, r.screenshotUrl))
        .catch(() => { /* non-fatal */ });
      navigate({ to: "/project/$id", params: { id: project.id } });
    } catch (e) {
      setGhError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setGhBusy(false);
      setGhProgress(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f4f5] text-slate-950 lg:h-screen lg:overflow-hidden">
      <div className="grid min-h-screen lg:grid-cols-[minmax(360px,38vw)_1fr]">
        <aside className="flex min-h-screen flex-col border-r border-slate-200 bg-[#f7f7f8]">
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold">
                <div className="h-4 w-4 rounded bg-gradient-to-br from-orange-400 via-pink-500 to-violet-600" />
                <span className="truncate">SwayBuilder</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">Previewing last saved version</p>
            </div>
            <span className="text-slate-500">⌄</span>
          </header>

          <div className="flex-1 overflow-y-auto p-4">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
                <h2 className="font-semibold">Generation quality checklist</h2>
                <span className="text-slate-500">♡</span>
              </div>
              <div className="grid grid-cols-2 gap-2 px-4 py-3 text-center text-sm">
                <span className="rounded-lg border border-slate-300 py-2">Structured</span>
                <span className="rounded-lg border border-slate-300 py-2">Validated</span>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
              <p className="font-medium text-slate-800">What this builder optimizes:</p>
              <p><span className="mr-2 text-slate-500">1.</span><strong>Prompt relevance</strong> starts from your words instead of a hidden preset.</p>
              <p><span className="mr-2 text-slate-500">2.</span><strong>Preview routing</strong> keeps generated multi-page sites testable.</p>
              <p><span className="mr-2 text-slate-500">3.</span><strong>Validation</strong> catches broken links, placeholders, and unsafe paths before save.</p>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-slate-300 bg-white px-3 py-1.5">Structured output</span>
              <span className="rounded-full border border-slate-300 bg-white px-3 py-1.5">Link checks</span>
              <span className="rounded-full border border-slate-300 bg-white px-3 py-1.5">Safe preview</span>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span>Prompt</span>
                <span className="rounded-full border border-slate-300 px-3 py-1 text-xs">Ready</span>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
                }}
                placeholder="Describe the site you want to build..."
                rows={3}
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-violet-400"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-full border border-slate-300 text-lg" aria-hidden="true">+</span>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Build⌄</span>
                  <button onClick={start} disabled={!prompt.trim()} className="grid h-8 w-8 place-items-center rounded-full bg-slate-800 text-white disabled:bg-slate-300">↑</button>
                </div>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Github className="h-4 w-4" /> Import from GitHub</div>
              <div className="flex gap-2">
                <input value={ghUrl} onChange={(e) => setGhUrl(e.target.value)} placeholder="https://github.com/owner/repo" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-violet-400" />
                <button onClick={importRepo} disabled={ghBusy || !ghUrl.trim()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300">{ghBusy ? (ghProgress && ghProgress.total > 0 ? `${ghProgress.loaded}/${ghProgress.total}` : "Loading…") : "Import"}</button>
              </div>
              {ghError && <p className="mt-2 text-xs text-red-600">{ghError}</p>}
            </div>
          </div>
        </aside>

        <main className="min-h-screen overflow-y-auto bg-[#08090d] p-3 text-white lg:p-0">
          <div className="min-h-screen overflow-hidden rounded-[24px] border border-[#26283a] bg-[#090a0f] shadow-2xl shadow-black/40 lg:rounded-l-[28px] lg:rounded-r-none">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1b1d28] bg-[#0b0c12] px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/30"><Sparkles className="h-5 w-5" /></div>
                <div>
                  <div className="font-bold">SwayBuilder Preview</div>
                  <div className="text-xs text-slate-400">Describe any website or app and preview generated files instantly.</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-300">✦ Quality-guided AI</span>
                <span className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-slate-900">Preview</span>
                <span className="rounded-full bg-gradient-to-r from-violet-500 to-blue-600 px-4 py-1.5 text-sm font-semibold">Generate</span>
              </div>
            </header>

            <div className="grid min-h-[calc(100vh-67px)] lg:grid-cols-[230px_1fr]">
              <nav className="hidden border-r border-[#1b1d28] bg-[#07080d] p-4 lg:block">
                <div className="mb-8 flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400"><Sparkles className="h-5 w-5" /></div>
                  <div><div className="text-xs font-black tracking-[0.25em]">SWAY</div><div className="-mt-1 text-lg font-black text-cyan-300">BUILD</div></div>
                </div>
                {["Projects", "Generate", "PREVIEW", "QUALITY", "Prompt Fit", "Page Links", "Safe Sandbox", "Export"].map((item) => (
                  <span key={item} className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${item === "Generate" ? "bg-violet-500/15 text-violet-300" : item === item.toUpperCase() ? "text-[10px] font-semibold tracking-widest text-slate-500" : "text-slate-400"}`}>
                    {item}{["Page Links", "Safe Sandbox"].includes(item) && <span className="rounded-full bg-violet-500/20 px-1.5 py-0.5 text-[9px] text-violet-300">On</span>}
                  </span>
                ))}
                <div className="mt-8 rounded-xl border border-[#242735] bg-[#0d0f16] p-3 text-xs text-slate-400">
                  <div className="mb-2 flex justify-between"><span>LOCAL PROJECTS</span><span>Ready</span></div>
                  <div className="text-lg font-bold text-white"><span className="text-cyan-300">0</span> generated</div>
                  <div className="mt-3 h-1.5 rounded-full bg-slate-800"><div className="h-full w-1/5 rounded-full bg-red-500" /></div>
                  <p className="mt-3 text-red-300">Validation checks run before changes save</p>
                </div>
              </nav>

              <section className="px-4 py-5 lg:px-7">
                <div className="mb-5 flex justify-center gap-2 text-sm">
                  <span className="rounded-full bg-black px-5 py-2 font-medium">▷ Create</span>
                  <span className="rounded-full px-4 py-2 text-slate-400">⇧ Import</span>
                  <span className="rounded-full px-4 py-2 text-slate-400">↻ History</span>
                </div>

                <div className="mx-auto max-w-3xl rounded-2xl border border-violet-500/30 bg-[#11131a] shadow-2xl shadow-violet-950/25">
                  <div className="border-b border-[#242735] px-4 py-3">
                    <div className="mb-3 flex gap-3"><span className="rounded-full bg-violet-500/20 px-4 py-1.5 text-sm font-semibold text-violet-300">▷ Website</span><span className="text-sm font-medium text-slate-400">▣ App UI <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-white">Beta</span></span></div>
                    <div className="flex gap-2 text-xs"><span className="rounded-lg bg-[#090a0f] px-3 py-1.5">🧭 Multi-page</span><span className="rounded-lg bg-[#090a0f] px-3 py-1.5 text-slate-400">📝 Static output</span></div>
                  </div>
                  <div className="p-4">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400"><span>Prompt</span><span className="normal-case tracking-normal text-white">↻ Rewrite &nbsp; ✨ Enhance &nbsp; <span className="rounded bg-violet-500 px-2 py-1">Auto</span></span></div>
                    <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the site, app, landing page, or redesign you want..." className="h-20 w-full resize-none rounded-xl border border-[#2b3040] bg-[#090a0f] px-3 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-violet-400" />
                    <div className="mt-4 flex items-center gap-3">
                      <div className="relative grid h-20 w-20 place-items-center overflow-hidden rounded-xl border border-[#2b3040] bg-gradient-to-br from-violet-700 to-slate-900 text-xs text-violet-100">QA</div>
                      <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                        {["Prompt fit", "Page links", "Safe preview"].map((label) => <div key={label} className="rounded-xl border border-[#222631] bg-[#0b0c12] px-4 py-5 text-center text-xs font-semibold"><div className="mx-auto mb-2 grid h-8 w-8 place-items-center rounded-full bg-violet-500/20 text-violet-300">✦</div>{label}<div className="mt-1 text-[10px] font-normal text-slate-500">{label === "Prompt fit" ? "No preset bias" : label === "Page links" ? "Multi-page checks" : "Sandboxed iframe"}</div></div>)}
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2"><span className="rounded-xl bg-black px-5 py-2 text-xs">Guided</span><span className="rounded-xl bg-black px-5 py-2 text-xs">Responsive</span><span className="rounded-xl border border-[#2b3040] px-5 py-2 text-xs">🔒 Validated</span><button onClick={start} disabled={!prompt.trim()} className="ml-auto rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 px-10 py-2.5 text-sm font-bold shadow-lg shadow-violet-500/30 disabled:opacity-50">✨ Generate</button></div>
                  </div>
                </div>

                <div className="mx-auto mt-6 max-w-3xl">
                  <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-medium text-slate-400">Your projects</h2><button onClick={() => { const p = createProject("New project"); navigate({ to: "/project/$id", params: { id: p.id } }); }} className="rounded-lg border border-[#2b3040] px-3 py-1.5 text-xs text-slate-300">+ Blank project</button></div>
                  {projects.length === 0 ? <div className="rounded-xl border border-dashed border-[#2b3040] bg-white/5 p-6 text-center text-sm text-slate-400">No projects yet. Describe something above to get started.</div> : <div className="grid gap-3 sm:grid-cols-2">{projects.slice(0, 4).map((p) => <Link key={p.id} to="/project/$id" params={{ id: p.id }} className="rounded-xl border border-[#222631] bg-[#0d0f16] p-3 hover:border-violet-400/60"><div className="font-medium">{p.name}</div><div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Clock className="h-3 w-3" />{timeAgo(p.updatedAt)} · {Object.keys(p.files).length} files</div></Link>)}</div>}
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function inferProjectName(prompt: string) {
  const cleaned = prompt
    .replace(/^(build|create|make|design|generate)\s+(me\s+)?(a|an|the)?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New website";
  return cleaned.length > 40 ? cleaned.slice(0, 40) + "…" : cleaned;
}

function inferSiteType(prompt: string) {
  const lower = prompt.toLowerCase();
  if (lower.includes("dashboard")) return "Dashboard";
  if (lower.includes("portfolio")) return "Portfolio";
  if (lower.includes("restaurant")) return "Restaurant website";
  if (lower.includes("shop") || lower.includes("store") || lower.includes("ecommerce")) return "E-commerce website";
  if (lower.includes("landing")) return "Landing page";
  return "Custom website";
}

function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
