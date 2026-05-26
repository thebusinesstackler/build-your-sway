import { useEffect, useState } from "react";
import { getProject, listProjects, subscribe } from "./store";
import type { Project } from "./types";

export function useProject(id: string | undefined): Project | null {
  const [p, setP] = useState<Project | null>(() => (id ? getProject(id) : null));
  useEffect(() => {
    if (!id) return;
    setP(getProject(id));
    return subscribe(() => setP(getProject(id)));
  }, [id]);
  return p;
}

export function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>(() => listProjects());
  useEffect(() => {
    setList(listProjects());
    return subscribe(() => setList(listProjects()));
  }, []);
  return list;
}
