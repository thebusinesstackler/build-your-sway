import type { FileMap } from "./types";

/**
 * Compose a generated multi-file HTML/CSS/JS project into a single
 * srcDoc HTML string for the preview iframe.
 *
 * Strategy:
 * - Use index.html as the base (or a minimal fallback).
 * - Inline all .css files into a <style> tag in <head>.
 * - Inline all .js files (in path-sorted order) as a single <script type="module">
 *   at the end of <body>, exposing each module-like file under window if needed.
 * - Strip <link rel="stylesheet"> and <script src> referencing local files so
 *   we don't try to fetch unbundled resources.
 */
export function composePreview(files: FileMap, entryPath?: string): string {
  const entries = Object.entries(files);
  if (entries.length === 0) {
    return emptyDoc("Your preview will appear here once the AI generates files.");
  }

  const cssFiles = entries.filter(([p]) => p.endsWith(".css"));
  const jsFiles = entries
    .filter(([p]) => p.endsWith(".js") || p.endsWith(".mjs"))
    .sort(([a], [b]) => a.localeCompare(b));

  const htmlEntryPath =
    (entryPath && files[entryPath] ? entryPath : undefined) ??
    (files["index.html"] ? "index.html" : undefined) ??
    (files["dist/index.html"] ? "dist/index.html" : undefined) ??
    (files["build/index.html"] ? "build/index.html" : undefined) ??
    (files["public/index.html"] ? "public/index.html" : undefined) ??
    (files["out/index.html"] ? "out/index.html" : undefined) ??
    Object.keys(files).find((p) => p.endsWith(".html"));
  const htmlEntry = htmlEntryPath ? files[htmlEntryPath] : undefined;

  // No runnable HTML/JS (e.g. a TS-only import from GitHub) — show a
  // file-tree + README "project overview" so the preview is never blank.
  if (!htmlEntry && jsFiles.length === 0) {
    return overviewDoc(files);
  }

  const htmlBase =
    htmlEntry ?? `<!doctype html><html><body><div id="app"></div></body></html>`;

  const inlineCss = cssFiles.map(([, c]) => c).join("\n\n");
  const inlineJs = jsFiles.map(([p, c]) => `// ---- ${p} ----\n${c}`).join("\n\n");
  const pagePaths = Object.keys(files).filter((p) => p.endsWith(".html")).sort();

  // Strip local <link rel="stylesheet"> and <script src="..."> references.
  // The preview runtime serves a transformed srcdoc, so we inline local CSS/JS
  // while leaving remote resources alone.
  let doc = htmlBase
    .replace(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi, "")
    .replace(/<script[^>]*\ssrc=["'](?!https?:|\/\/)[^"']+["'][^>]*><\/script>/gi, "");

  const runtimeTag = `<script>${previewRuntimeScript(htmlEntryPath ?? "index.html", pagePaths)}</script>`;

  // Inject CSS into <head>
  const styleTag = inlineCss ? `<style>${inlineCss}</style>` : "";
  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${styleTag}${runtimeTag}</head>`);
  } else {
    doc = `<head>${styleTag}${runtimeTag}</head>` + doc;
  }

  // Inject generated JS as an actual module. This preserves generated
  // top-level await/import/export syntax better than wrapping it in a classic
  // script function. Errors are surfaced by the runtime error listeners above.
  const scriptTag = inlineJs ? `<script type="module">\n${inlineJs}\n</script>` : "";
  if (/<\/body>/i.test(doc)) {
    doc = doc.replace(/<\/body>/i, `${scriptTag}</body>`);
  } else {
    doc = doc + scriptTag;
  }

  return doc;
}

function previewRuntimeScript(entryPath: string, pagePaths: string[]) {
  return `(() => {
    const pagePaths = new Set(${JSON.stringify(pagePaths)});
    const entryPath = ${JSON.stringify(entryPath)};
    const normalizePath = (href) => {
      try {
        const url = new URL(href, 'https://preview.swaybuilder.local/' + entryPath);
        if (url.origin !== 'https://preview.swaybuilder.local') return null;
        let path = url.pathname.replace(/^\\//, '') || 'index.html';
        path = path.replace(/#.*$/, '');
        if (pagePaths.has(path)) return path;
        if (pagePaths.has(path.replace(/\\/$/, '') + '/index.html')) return path.replace(/\\/$/, '') + '/index.html';
        return null;
      } catch { return null; }
    };
    window.addEventListener('click', (event) => {
      const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(href)) return;
      const path = normalizePath(href);
      if (!path) return;
      event.preventDefault();
      window.parent.postMessage({ type: 'swaybuilder:navigate-preview', path }, '*');
    });
    const showError = (message) => {
      const pre = document.createElement('pre');
      pre.style.cssText = 'position:fixed;left:1rem;right:1rem;bottom:1rem;z-index:99999;max-height:35vh;overflow:auto;border:1px solid #ef4444;background:#190b0b;color:#fecaca;padding:1rem;border-radius:12px;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap';
      pre.textContent = 'Preview JavaScript error:\\n' + message;
      document.body.appendChild(pre);
    };
    window.addEventListener('error', (event) => showError(event.message || String(event.error || 'Unknown error')));
    window.addEventListener('unhandledrejection', (event) => showError(String(event.reason || 'Unhandled promise rejection')));
  })();`;
}

function emptyDoc(msg: string) {
  return `<!doctype html><html><head><style>
    body{margin:0;display:flex;align-items:center;justify-content:center;height:100vh;
      font-family:ui-sans-serif,system-ui;background:#0a0a0b;color:#71717a;text-align:center;padding:2rem}
  </style></head><body><div>${msg}</div></body></html>`;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Tiny markdown renderer — headings, bold/italic/code, links, lists, paragraphs.
function renderMarkdown(md: string): string {
  const esc = escapeHtml(md);
  const lines = esc.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  let inCode = false;
  for (const line of lines) {
    if (/^```/.test(line)) {
      if (inCode) { out.push("</code></pre>"); inCode = false; }
      else { out.push('<pre><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(line); continue; }
    if (/^\s*[-*+]\s+/.test(line)) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push("<li>" + inline(line.replace(/^\s*[-*+]\s+/, "")) + "</li>");
      continue;
    }
    if (inList) { out.push("</ul>"); inList = false; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); continue; }
    if (!line.trim()) { out.push(""); continue; }
    out.push("<p>" + inline(line) + "</p>");
  }
  if (inList) out.push("</ul>");
  if (inCode) out.push("</code></pre>");
  return out.join("\n");
}
function inline(s: string) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function overviewDoc(files: FileMap): string {
  const paths = Object.keys(files).sort();
  const readmePath = paths.find((p) => /^readme(\.md|\.mdx|\.txt)?$/i.test(p))
    ?? paths.find((p) => /\/readme(\.md|\.mdx|\.txt)?$/i.test(p));
  const readme = readmePath ? files[readmePath] : null;

  // Group by top-level folder
  const tree: Record<string, string[]> = {};
  for (const p of paths) {
    const seg = p.includes("/") ? p.split("/")[0] + "/" : "/";
    (tree[seg] ||= []).push(p);
  }
  const treeHtml = Object.entries(tree)
    .map(([folder, items]) => {
      const head = `<div class="folder">${escapeHtml(folder)} <span class="count">${items.length}</span></div>`;
      const li = items
        .slice(0, 40)
        .map((p) => `<li>${escapeHtml(p)}</li>`)
        .join("");
      const more = items.length > 40 ? `<li class="more">+ ${items.length - 40} more</li>` : "";
      return `${head}<ul>${li}${more}</ul>`;
    })
    .join("");

  const readmeHtml = readme
    ? `<section class="readme"><div class="label">${escapeHtml(readmePath!)}</div>${renderMarkdown(readme)}</section>`
    : `<section class="readme empty">No README found. This project has ${paths.length} files — open the Code tab to browse them.</section>`;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    :root{color-scheme:dark}
    *{box-sizing:border-box}
    body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
      background:#0a0a0b;color:#e4e4e7;line-height:1.55}
    .wrap{display:grid;grid-template-columns:240px 1fr;min-height:100vh}
    aside{border-right:1px solid #27272a;padding:16px 12px;background:#0f0f10;overflow:auto}
    aside h2{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#71717a;margin:0 0 12px}
    .folder{font-size:12px;font-weight:600;color:#a1a1aa;margin:10px 0 4px;display:flex;justify-content:space-between}
    .count{color:#52525b;font-weight:400}
    aside ul{list-style:none;padding:0;margin:0 0 6px}
    aside li{font-size:11px;color:#d4d4d8;padding:2px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    aside li.more{color:#71717a;font-style:italic}
    main{padding:32px 40px;max-width:780px;overflow:auto}
    .readme .label{font-size:11px;color:#71717a;font-family:ui-monospace,monospace;margin-bottom:16px}
    .readme.empty{color:#71717a;font-style:italic}
    h1,h2,h3,h4{color:#fafafa;line-height:1.25;margin:1.4em 0 .5em}
    h1{font-size:1.9em;border-bottom:1px solid #27272a;padding-bottom:.3em}
    h2{font-size:1.4em}
    h3{font-size:1.15em}
    p{margin:.6em 0}
    a{color:#60a5fa;text-decoration:none}
    a:hover{text-decoration:underline}
    code{background:#1f1f22;padding:1px 6px;border-radius:4px;font-size:.88em;font-family:ui-monospace,monospace;color:#fbbf24}
    pre{background:#111113;border:1px solid #27272a;padding:14px;border-radius:8px;overflow:auto}
    pre code{background:transparent;color:#e4e4e7;padding:0}
    ul,ol{padding-left:1.4em}
    strong{color:#fafafa}
  </style></head><body>
    <div class="wrap">
      <aside><h2>Files · ${paths.length}</h2>${treeHtml}</aside>
      <main>${readmeHtml}</main>
    </div>
  </body></html>`;
}

