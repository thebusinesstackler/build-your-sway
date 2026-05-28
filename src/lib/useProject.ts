import { useEffect, useState } from "react";
import { getProject, hydrate, listProjects, subscribe } from "./store";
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
    let cancelled = false;
    hydrate().then(() => {
      if (!cancelled) setP(getProject(id));
    });
    const unsub = subscribe(() => {
      if (!cancelled) setP(getProject(id));
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [id]);
  return p;
}

export function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>([]);
  useEffect(() => {
    let cancelled = false;
    hydrate().then(() => {
      if (!cancelled) setList(listProjects());
    });
    const unsub = subscribe(() => {
      if (!cancelled) setList(listProjects());
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);
  return list;
}
