# OpenAI setup for SwayBuilder

SwayBuilder calls OpenAI from the Supabase `generate` Edge Function. Keep your OpenAI API key server-side; do **not** add it to client-side `VITE_` variables or expose it in browser code.

## Required secret

```bash
supabase secrets set OPENAI_API_KEY=sk-your-real-key
```

## Optional settings

```bash
supabase secrets set OPENAI_MODEL=gpt-5.5
supabase secrets set OPENAI_BASE_URL=https://api.openai.com/v1
```

## Local Supabase functions

If you run the function locally, provide the same variables through your local Supabase function environment. For example:

```bash
supabase functions serve generate --env-file ./supabase/.env.local
```

Create `supabase/.env.local` locally and keep it out of git:

```bash
OPENAI_API_KEY=sk-your-real-key
OPENAI_MODEL=gpt-5.5
OPENAI_BASE_URL=https://api.openai.com/v1
```

## Production checklist

- Add `OPENAI_API_KEY` in your Supabase project secrets or hosting provider server-side environment.
- Never commit a real OpenAI API key to this repository.
- Do not prefix the key with `VITE_`; that would expose it to the browser.
- Redeploy the `generate` function after changing secrets.
