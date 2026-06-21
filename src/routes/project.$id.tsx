import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/project/$id")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({
    q: typeof s.q === "string" ? s.q : undefined,
  }),
});