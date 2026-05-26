import { useEffect, useState } from "react";
import { getProject, listProjects, subscribe } from "./store";
import type { Project } from "./types";

export function useProject(id: string | undefined): Project | null | undefined {
  // undefined = not yet loaded on client (matches server render);
  // null     = loaded, not found
  const [p, setP] = useState<Project | null | undefined>(undefined);
  useEffect(() => {
    if (!id) {
      setP(null);
      return;
    }
    setP(getProject(id));
    const unsub = subscribe(() => setP(getProject(id)));
    return unsub;
  }, [id]);
  return p;
}

export function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>([]);
  useEffect(() => {
    setList(listProjects());
    const unsub = subscribe(() => setList(listProjects()));
    return unsub;
  }, []);
  return list;
}
