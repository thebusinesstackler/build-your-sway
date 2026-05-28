import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface GithubConnection {
  github_login: string | null;
  github_avatar_url: string | null;
  scope: string | null;
  created_at: string;
}

export const getMyGithubConnection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GithubConnection | null> => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("github_connections")
      .select("github_login, github_avatar_url, scope, created_at")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  });

export const disconnectGithub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("github_connections")
      .delete()
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
