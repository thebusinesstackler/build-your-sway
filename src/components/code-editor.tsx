import Editor from "@monaco-editor/react";

const LANG_MAP: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", html: "html", css: "css", scss: "scss", md: "markdown", mdx: "markdown",
  yml: "yaml", yaml: "yaml", py: "python", rb: "ruby", go: "go", rs: "rust", java: "java",
  php: "php", sh: "shell", bash: "shell", sql: "sql", xml: "xml", svg: "xml",
};

export function CodeEditor({
  path,
  value,
  onChange,
}: {
  path: string | null;
  value: string;
  onChange?: (v: string) => void;
}) {
  const ext = (path?.split(".").pop() || "").toLowerCase();
  const language = LANG_MAP[ext] || "plaintext";
  return (
    <Editor
      key={path || "empty"}
      height="100%"
      language={language}
      value={value}
      theme="vs-dark"
      onChange={(v) => onChange?.(v ?? "")}
      options={{
        readOnly: !onChange,
        minimap: { enabled: false },
        fontSize: 12,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        wordWrap: "on",
        renderLineHighlight: "all",
        automaticLayout: true,
        padding: { top: 8 },
      }}
    />
  );
}
