import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/project/$id")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === "string" ? search.q : undefined,
  }),
});
