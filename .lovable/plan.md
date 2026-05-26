# SwayBuilder — Plan

A Bolt.new-inspired no-code builder. Users describe an app in chat, AI generates and edits a virtual multi-file project, and a sandboxed iframe previews it live. No accounts — projects persist in browser storage.

## Core experience

1. **Home / Projects** — list of projects from localStorage, "New project" prompt input (Bolt-style hero).
2. **Builder workspace** (3-pane):
   - **Left:** Chat thread + task list (current/queued/done changes).
   - **Center:** File tree + Monaco-style code viewer (read-only, tabs).
   - **Right:** Live preview iframe + Preview/Code toggle.
3. **Iterative edits** — user sends a follow-up like "add a dark mode toggle"; AI returns a patch (file writes/deletes) applied to project state; preview refreshes.

## Architecture

```text
┌──────────────────────────────────────────────┐
│  React app (Vite)                            │
│  ├─ Pages: /, /project/:id                   │
│  ├─ Zustand store (projects, messages, files)│
│  ├─ localStorage persistence                 │
│  └─ Sandboxed iframe (srcDoc) for preview    │
└──────────────────┬───────────────────────────┘
                   │ supabase.functions.invoke
                   ▼
┌──────────────────────────────────────────────┐
│  Edge function: /generate                    │
│  → Lovable AI Gateway (gemini-3-flash)       │
│  → Tool calling: write_file / delete_file    │
│  → Returns assistant message + file ops      │
└──────────────────────────────────────────────┘
```

### Generated apps
v1 targets **single-page HTML/CSS/JS projects** (index.html + style.css + script.js + extra files). The preview composes these into one HTML document via `srcDoc` — no bundler, no React-in-React. This keeps the sandbox simple while still feeling like a real multi-file project.

### AI contract
System prompt instructs the model to act as a web app generator. Uses **tool calling** for structured output:
- `write_file(path, content)` — create or overwrite
- `delete_file(path)` — remove
- Plus a natural-language reply shown in chat

Full conversation history + current file manifest sent on each turn so the model can do incremental edits.

### Tasks
Each user message becomes a "task" with status (pending → running → done/failed). Shown in the left panel with timestamps; clicking restores that snapshot (file state stored per task).

## Design (dark Bolt-like)

- Background `#0a0a0b`, panel `#141416`, border `#26262a`, text `#e8e8ea`, accent electric blue `#3b82f6`.
- Inter for UI, JetBrains Mono for code/file names.
- Tight 8px spacing, subtle 1px borders, no large shadows.
- Resizable split panels (chat | code | preview).
- Streaming chat tokens, animated task chips.

## Build steps

1. Enable Lovable Cloud + Lovable AI Gateway.
2. Scaffold routes, Zustand store with localStorage middleware, types (`Project`, `Task`, `Message`, `FileNode`).
3. Build home page (project list + new-project hero input).
4. Build builder workspace shell with resizable panels.
5. Implement chat UI with markdown rendering + streaming.
6. Edge function `generate` calling Lovable AI Gateway with tool-calling for file ops.
7. Apply file ops to store; render file tree + code viewer (read-only with syntax highlight via Shiki or Prism).
8. Build sandbox preview iframe that composes HTML/CSS/JS files into one doc.
9. Task panel with snapshots + restore.
10. Polish: empty states, loading, error toasts for 429/402.

## Out of scope (v1)

- Real React/Vite project generation (HTML/CSS/JS only).
- Code editing by hand inside SwayBuilder (read-only viewer; iterate via chat).
- Auth, sharing, deployment, collaboration.
- Image generation inside generated apps.

## Technical notes

- **Persistence:** Zustand `persist` middleware → localStorage. One key per project + index.
- **Preview composition:** Inline `<style>` from CSS files, `<script>` from JS files, body from index.html `<body>`. Re-render iframe on any file change.
- **Token streaming:** SSE from edge function for chat reply; file ops parsed from final tool call (non-streamed for atomicity).
- **Cost guard:** Default model `google/gemini-3-flash-preview`. Surface 429/402 errors as toasts.

Ready to build on approval.
