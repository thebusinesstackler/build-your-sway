import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/github/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state") || "";
        if (!code) return new Response("Missing code", { status: 400 });

        const cookieHeader = request.headers.get("cookie") || "";
        const stateCookie = cookieHeader
          .split(";")
          .map((s) => s.trim())
          .find((s) => s.startsWith("gh_oauth_state="))
          ?.split("=")[1];
        if (!stateCookie || stateCookie !== state) {
          return new Response("Invalid state", { status: 400 });
        }
        const returnTo = decodeURIComponent(state.split(":")[1] ?? "/");

        const clientId = process.env.GITHUB_OAUTH_CLIENT_ID!;
        const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET!;
        const redirectUri = `${url.origin}/api/github/callback`;

        const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: redirectUri,
          }),
        });
        const token = (await tokenRes.json()) as {
          access_token?: string;
          token_type?: string;
          scope?: string;
          error?: string;
          error_description?: string;
        };
        if (!token.access_token) {
          return new Response(`OAuth failed: ${token.error_description || token.error || "no token"}`, { status: 400 });
        }

        // Get GitHub user info
        const ghUser = await fetch("https://api.github.com/user", {
          headers: {
            Authorization: `Bearer ${token.access_token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "lovable-app",
          },
        }).then((r) => r.json()) as { id?: number; login?: string; avatar_url?: string };

        // Need authenticated Supabase user — read access_token from Authorization cookie
        // Supabase stores session in localStorage on browser; we use the `sb-<ref>-auth-token` cookie if present
        // Instead, require a short bearer cookie set by the client before redirect: gh_user_token
        const supabaseTokenCookie = cookieHeader
          .split(";")
          .map((s) => s.trim())
          .find((s) => s.startsWith("sb-access-token="))
          ?.split("=")[1];
        if (!supabaseTokenCookie) {
          return new Response(
            "Not signed in. Please sign in first and try connecting GitHub again.",
            { status: 401 },
          );
        }
        const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(supabaseTokenCookie);
        if (userErr || !userData.user) {
          return new Response("Auth check failed", { status: 401 });
        }

        const { error: upsertErr } = await supabaseAdmin
          .from("github_connections")
          .upsert({
            user_id: userData.user.id,
            access_token: token.access_token,
            token_type: token.token_type ?? null,
            scope: token.scope ?? null,
            github_user_id: ghUser.id ?? null,
            github_login: ghUser.login ?? null,
            github_avatar_url: ghUser.avatar_url ?? null,
          }, { onConflict: "user_id" });
        if (upsertErr) {
          return new Response(`DB write failed: ${upsertErr.message}`, { status: 500 });
        }

        return new Response(null, {
          status: 302,
          headers: {
            Location: returnTo,
            "Set-Cookie": `gh_oauth_state=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly; Secure`,
          },
        });
      },
    },
  },
});
