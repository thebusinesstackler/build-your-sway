import type { Project } from "./types";

// Deterministic color from project id so each card looks distinct but stable.
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function colorPair(seed: string): [string, string] {
  const h = hash(seed);
  const h1 = h % 360;
  const h2 = (h1 + 40 + ((h >> 8) % 60)) % 360;
  return [`hsl(${h1} 70% 55%)`, `hsl(${h2} 65% 35%)`];
}

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateThumbnail(p: Project): string {
  const [c1, c2] = colorPair(p.id);
  const fileCount = Object.keys(p.files).length;
  const name = (p.name || "Untitled").slice(0, 28);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  // Look for a hint at language/type from file extensions
  const exts = new Set(
    Object.keys(p.files)
      .map((f) => f.split(".").pop()?.toLowerCase())
      .filter(Boolean) as string[],
  );
  const tag = exts.has("tsx") || exts.has("ts")
    ? "TypeScript"
    : exts.has("html")
      ? "Web"
      : exts.has("py")
        ? "Python"
        : fileCount === 0
          ? "Empty"
          : "Project";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.3" cy="0.2" r="0.8">
        <stop offset="0%" stop-color="rgba(255,255,255,0.25)"/>
        <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
      </radialGradient>
    </defs>
    <rect width="400" height="240" fill="url(#g)"/>
    <rect width="400" height="240" fill="url(#glow)"/>
    <g font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif" fill="#fff">
      <text x="24" y="56" font-size="64" font-weight="700" opacity="0.95">${esc(initials)}</text>
      <text x="24" y="200" font-size="16" font-weight="600">${esc(name)}</text>
      <text x="24" y="220" font-size="11" opacity="0.75">${tag} · ${fileCount} file${fileCount === 1 ? "" : "s"}</text>
    </g>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
