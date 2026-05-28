import { useEffect, useState } from "react";
import { Github, Loader2, Check } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { getMyGithubConnection, type GithubConnection } from "@/lib/github-connection.functions";

export function ConnectGithubButton() {
  const { user } = useAuth();
  const [conn, setConn] = useState<GithubConnection | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) { setConn(null); return; }
    let alive = true;
    getMyGithubConnection().then((c) => { if (alive) setConn(c); }).catch(() => {});
    return () => { alive = false; };
  }, [user]);

  async function connect() {
    if (!user) {
      window.location.href = "/login";
      return;
    }
    setLoading(true);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      window.location.href = "/login";
      return;
    }
    // Set short-lived cookie so the callback can identify the user.
    document.cookie = `sb-access-token=${token}; Path=/api/github; Max-Age=600; SameSite=Lax; Secure`;
    const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = `/api/github/start?return_to=${returnTo}`;
  }

  if (conn) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground">
        <Check className="h-3 w-3 text-emerald-400" />
        <Github className="h-3 w-3" />
        {conn.github_login}
      </span>
    );
  }

  return (
    <button
      onClick={connect}
      disabled={loading}
      className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-50"
    >
      {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Github className="h-3 w-3" />}
      Connect GitHub
    </button>
  );
}
