import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { PageMap } from "@/components/page-map";
import { useProject } from "@/lib/useProject";

export const Route = createFileRoute("/project/$id/map")({
  ssr: false,
  component: ProjectMapPage,
});

function ProjectMapPage() {
  const { id } = Route.useParams();
  const project = useProject(id);

  if (project === undefined) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (project === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-muted-foreground">
        Project not found.
        <Link to="/" className="ml-2 underline">Go home</Link>
      </div>
    );
  }

  const pages = Object.keys(project.files).filter((path) => path.endsWith(".html")).sort();

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border bg-[var(--color-panel)] px-4 py-2">
        <Link
          to="/project/$id"
          params={{ id: project.id }}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to builder
        </Link>
        <div className="truncate text-sm font-medium">{project.name} · Page map</div>
      </header>
      <div className="min-h-0 flex-1">
        <PageMap
          files={project.files}
          pages={pages}
          activePage={pages[0] ?? null}
          onSelectPage={() => {
            // Standalone map route is read-only; open the builder to preview/edit a page.
          }}
        />
      </div>
    </div>
  );
}
