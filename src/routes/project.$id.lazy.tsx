import { createLazyFileRoute } from "@tanstack/react-router";
import { ProjectPage } from "@/components/project-page";

export const Route = createLazyFileRoute("/project/$id")({
  component: ProjectPage,
});
