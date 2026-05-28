## What I found

1. **GitHub import is partially broken** — `src/lib/github.ts` calls `await import("./github.functions")` dynamically. The TanStack server-fn Vite plugin reliably rewrites *static* imports to RPC stubs; dynamic imports can slip through and try to execute server code in the browser. That's the likely cause of "didn't process all of them / didn't work".
2. **Preview shows a file-tree overview**, not the actual app — because the imported repo is React/TS/Next/Vite source, there's no `index.html` to render. The composer falls back to `overviewDoc`.
3. **`.env` files are filtered out** — `parseGithubUrl`/`importGithubRepo` accept dotfiles, but `src/lib/github.functions.ts` is fine; the real problem is `BINARY_SKIP` for `lock` etc. is OK but the user wants confirmation `.env*` come through. They will, since dotfiles are explicitly allowed.
4. **Layout is a fixed 3-col grid** — Files panel can't collapse.
5. `GITHUB_TOKEN` is configured. Good.

## Plan

### 1. Fix the import (reliability)
- In `src/lib/github.ts`, replace the dynamic `await import("./github.functions")` with a **static import** at the top of the file. This guarantees the Vite server-fn plugin rewrites it to a typed RPC stub on the client.
- Do the same in `src/routes/project.$id.tsx` for `pushRepoServer`.
- Bump server-side per-file timeout retry from 3→4 and add a `Promise.allSettled` guard so a single bad blob never aborts the import.

### 2. Show the real website in Preview
We can't run a Vite/Next bundle inside the iframe. The realistic "shows the website ready for me to edit" is a **two-tier preview**:
- **Tier A — static repos**: if the repo has `index.html` at root (or in a `dist`/`public` subdir), compose & render it (already works for the root case; extend to `dist/` and `public/`).
- **Tier B — framework repos (React/Vite/Next/etc.)**: server-side fetch the repo's published site and render a **live screenshot + clickable link** as the preview. We get the URL from, in priority order:
  1. GitHub repo metadata `homepage` field (set on most deployed repos)
  2. `vercel.json` / `netlify.toml` / `package.json#homepage`
  3. GitHub Pages default `https://{owner}.github.io/{repo}`
- New server fn `getSitePreview({ owner, repo })` returns `{ url, screenshotDataUrl }`. Screenshot is fetched from a free service (`https://api.microlink.io/?url=...&screenshot=true&embed=screenshot.url`) — no key required.
- The Preview pane shows the screenshot full-bleed with a "Open live site ↗" button when Tier B is used. Editing the code still updates the file panel; once the user changes an HTML file, Tier A takes over automatically.
- The card thumbnail on the home page uses the same screenshot, so imported projects look like real projects instead of placeholder gradients.

### 3. Bring over `.env*`
- Server-side: explicitly whitelist any path matching `/(^|\/)\.env(\..+)?$/` so it bypasses the binary-extension filter (it already does, but make it explicit and add it to a returned `envFilesFound: string[]` so the UI can confirm).
- On the project page, if `envFilesFound.length > 0`, show a small banner: "Imported N env file(s): .env.example, .env.production". If the repo's real `.env` was gitignored (the common case), the banner explains: "Real secrets aren't on GitHub — paste them into .env in the file panel and they'll be saved with the project."

### 4. Collapsible Files panel only
- Replace the `grid-cols-[320px_240px_1fr]` with a flex layout that keeps Chat and Preview fixed/flex and makes the Files column collapsible.
- Add a chevron toggle in the Files header (`PanelLeftClose` / `PanelLeftOpen` from lucide). Persist collapsed state per-project in localStorage.
- Collapsed = 32px rail with just the icon; expanded = 240px as today.

## Files to touch

- `src/lib/github.ts` — static import of server fn, propagate `envFilesFound`.
- `src/lib/github.functions.ts` — explicit `.env*` allowlist, return `envFilesFound`, add new `getSitePreview` server fn (fetches homepage URL + microlink screenshot).
- `src/lib/types.ts` — add optional `siteUrl?: string`, `screenshotUrl?: string`, `envFilesFound?: string[]` on `Project`.
- `src/lib/store.ts` — persist the new fields; small `setSitePreview` helper.
- `src/lib/preview.ts` — extend HTML lookup to `dist/index.html`, `public/index.html`, `build/index.html`, `out/index.html`.
- `src/routes/index.tsx` — after import, call `getSitePreview` and save `screenshotUrl` as the thumbnail. Static import of server fn.
- `src/routes/project.$id.tsx` — collapsible Files column, env banner, Tier-B screenshot preview when no renderable HTML, static import of `pushRepoServer`.

## Out of scope
- Actually executing arbitrary React/Vite/Next projects in the browser. Not feasible on this stack (no WebContainers).
- Pulling secrets from anywhere other than committed repo files. GitHub Actions Secrets are not downloadable via the API by design.