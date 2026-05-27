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
export function composePreview(files: FileMap): string {
  const entries = Object.entries(files);
  if (entries.length === 0) {
    return emptyDoc("Your preview will appear here once the AI generates files.");
  }

  const cssFiles = entries.filter(([p]) => p.endsWith(".css"));
  const jsFiles = entries
    .filter(([p]) => p.endsWith(".js") || p.endsWith(".mjs"))
    .sort(([a], [b]) => a.localeCompare(b));

  const htmlEntry =
    files["index.html"] ??
    Object.entries(files).find(([p]) => p.endsWith(".html"))?.[1];

  // No runnable HTML/JS (e.g. a TS-only import from GitHub) — show a helpful
  // message instead of a blank iframe so the user knows the files imported.
  if (!htmlEntry && jsFiles.length === 0) {
    return emptyDoc(
      `${entries.length} file${entries.length === 1 ? "" : "s"} imported — no index.html or JS to preview. Open the Code tab to browse them.`,
    );
  }

  const htmlBase =
    htmlEntry ?? `<!doctype html><html><body><div id="app"></div></body></html>`;

  const inlineCss = cssFiles.map(([, c]) => c).join("\n\n");
  const inlineJs = jsFiles.map(([p, c]) => `// ---- ${p} ----\n${c}`).join("\n\n");

  // Strip local <link rel="stylesheet"> and <script src="..."> references
  let doc = htmlBase
    .replace(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi, "")
    .replace(/<script[^>]*\ssrc=["'](?!https?:|\/\/)[^"']+["'][^>]*><\/script>/gi, "");

  // Inject CSS into <head>
  const styleTag = inlineCss ? `<style>${inlineCss}</style>` : "";
  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${styleTag}</head>`);
  } else {
    doc = `<head>${styleTag}</head>` + doc;
  }

  // Inject JS before </body>
  const scriptTag = inlineJs ? `<script>(function(){\ntry{\n${inlineJs}\n}catch(e){console.error(e);document.body.insertAdjacentHTML('beforeend','<pre style=\"color:#f87171;padding:1rem;font:12px monospace\">'+String(e)+'</pre>')}\n})();</script>` : "";
  if (/<\/body>/i.test(doc)) {
    doc = doc.replace(/<\/body>/i, `${scriptTag}</body>`);
  } else {
    doc = doc + scriptTag;
  }

  return doc;
}

function emptyDoc(msg: string) {
  return `<!doctype html><html><head><style>
    body{margin:0;display:flex;align-items:center;justify-content:center;height:100vh;
      font-family:ui-sans-serif,system-ui;background:#0a0a0b;color:#71717a;text-align:center;padding:2rem}
  </style></head><body><div>${msg}</div></body></html>`;
}
