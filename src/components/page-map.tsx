import { useMemo } from "react";

interface PageMapNode {
  path: string;
  title: string;
  x: number;
  y: number;
  links: string[];
}

export function PageMap({
  files,
  pages,
  activePage,
  onSelectPage,
}: {
  files: Record<string, string>;
  pages: string[];
  activePage: string | null;
  onSelectPage: (path: string) => void;
}) {
  const { nodes, edges, width, height } = useMemo(() => buildPageMap(files, pages), [files, pages]);

  if (pages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        No HTML pages yet. Ask SwayBuilder to create multiple pages, then open Page map to see how they connect.
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto bg-[#08090d]">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-[var(--color-panel)]/95 px-4 py-2 text-xs backdrop-blur">
        <div>
          <div className="font-medium text-foreground">Visual page map</div>
          <div className="text-[11px] text-muted-foreground">
            {nodes.length} page{nodes.length === 1 ? "" : "s"} · {edges.length} detected link{edges.length === 1 ? "" : "s"}
          </div>
        </div>
        <div className="text-[11px] text-muted-foreground">
          Click a card to preview or edit that page.
        </div>
      </div>
      <div
        className="relative min-h-full"
        style={{
          width,
          height,
          backgroundImage: "radial-gradient(circle, rgba(148,163,184,.34) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <linearGradient id="page-map-line" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.65" />
            </linearGradient>
          </defs>
          {edges.map((edge) => {
            const midX = (edge.from.x + edge.to.x) / 2;
            const path = `M ${edge.from.x + 220} ${edge.from.y + 48} C ${midX} ${edge.from.y + 48}, ${midX} ${edge.to.y + 48}, ${edge.to.x} ${edge.to.y + 48}`;
            return (
              <path
                key={`${edge.from.path}->${edge.to.path}`}
                d={path}
                fill="none"
                stroke="url(#page-map-line)"
                strokeWidth="2"
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {nodes.map((node) => (
          <button
            key={node.path}
            onClick={() => onSelectPage(node.path)}
            className={`absolute w-[220px] rounded-xl border p-3 text-left shadow-2xl transition hover:-translate-y-0.5 hover:border-primary/70 ${
              activePage === node.path
                ? "border-primary/70 bg-primary/10 shadow-primary/20"
                : "border-border bg-[var(--color-panel)]/95 shadow-black/40"
            }`}
            style={{ left: node.x, top: node.y }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="grid h-5 w-5 place-items-center rounded bg-cyan-500/15 text-[10px] text-cyan-300">
                HTML
              </span>
              <span className="truncate text-sm font-semibold text-foreground">{node.title}</span>
            </div>
            <div className="truncate font-mono text-[11px] text-muted-foreground">{node.path}</div>
            <div className="mt-3 flex flex-wrap gap-1">
              {node.links.length === 0 ? (
                <span className="rounded bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">No local links</span>
              ) : (
                node.links.slice(0, 3).map((link) => (
                  <span key={link} className="max-w-full truncate rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                    → {link.replace(/^.*\//, "")}
                  </span>
                ))
              )}
              {node.links.length > 3 && (
                <span className="rounded bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  +{node.links.length - 3}
                </span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function buildPageMap(files: Record<string, string>, pages: string[]) {
  const pageSet = new Set(pages);
  const nodes: PageMapNode[] = pages.map((path, index) => {
    const depth = Math.min(path.split("/").length - 1, 4);
    const row = index % 6;
    const col = Math.floor(index / 6) + depth;
    const content = files[path] ?? "";
    const title =
      content.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ||
      path.replace(/^.*\//, "").replace(/\.html$/, "") ||
      "index";
    const links = extractPageLinks(content, path, pageSet);
    return {
      path,
      title,
      x: 80 + col * 300,
      y: 80 + row * 150 + (col % 2) * 42,
      links,
    };
  });
  const byPath = new Map(nodes.map((node) => [node.path, node]));
  const edges = nodes.flatMap((from) =>
    from.links
      .map((link) => {
        const to = byPath.get(link);
        return to ? { from, to } : null;
      })
      .filter(Boolean) as Array<{ from: PageMapNode; to: PageMapNode }>,
  );
  const width = Math.max(900, ...nodes.map((node) => node.x + 320));
  const height = Math.max(650, ...nodes.map((node) => node.y + 220));
  return { nodes, edges, width, height };
}

function extractPageLinks(content: string, fromPath: string, pageSet: Set<string>) {
  const links = new Set<string>();
  const linkRe = /<a\b[^>]*\shref=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(content))) {
    const normalized = normalizePageHref(match[1], fromPath, pageSet);
    if (normalized) links.add(normalized);
  }
  return Array.from(links);
}

function normalizePageHref(href: string, fromPath: string, pageSet: Set<string>) {
  if (!href || /^(https?:|mailto:|tel:|#|javascript:)/i.test(href)) return null;
  const withoutHash = href.split("#")[0].split("?")[0].replace(/^\//, "");
  if (!withoutHash) return null;
  const fromDir = fromPath.includes("/") ? fromPath.split("/").slice(0, -1).join("/") : "";
  const candidates = [
    withoutHash,
    withoutHash.endsWith("/") ? `${withoutHash}index.html` : `${withoutHash}/index.html`,
    withoutHash.endsWith(".html") ? withoutHash : `${withoutHash}.html`,
    fromDir ? `${fromDir}/${withoutHash}` : withoutHash,
    fromDir && !withoutHash.endsWith(".html") ? `${fromDir}/${withoutHash}.html` : "",
  ].filter(Boolean);
  return candidates.find((candidate) => pageSet.has(candidate)) ?? null;
}

