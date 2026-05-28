import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/github/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
        if (!clientId) return new Response("GITHUB_OAUTH_CLIENT_ID missing", { status: 500 });
        const returnTo = url.searchParams.get("return_to") || "/";
        const state = crypto.randomUUID() + ":" + encodeURIComponent(returnTo);
        const redirectUri = `${url.origin}/api/github/callback`;
        const gh = new URL("https://github.com/login/oauth/authorize");
        gh.searchParams.set("client_id", clientId);
        gh.searchParams.set("redirect_uri", redirectUri);
        gh.searchParams.set("scope", "repo read:user");
        gh.searchParams.set("state", state);
        return new Response(null, {
          status: 302,
          headers: {
            Location: gh.toString(),
            "Set-Cookie": `gh_oauth_state=${state}; Path=/; Max-Age=600; SameSite=Lax; HttpOnly; Secure`,
          },
        });
      },
    },
  },
});
