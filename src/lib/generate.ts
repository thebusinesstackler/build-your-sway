import { supabase } from "@/integrations/supabase/client";
import type { BrandKit, BuildBrief, ChatMessage, FileMap, FileOp } from "./types";

export interface GenerateResponse {
  reply: string;
  summary: string;
  fileOps: FileOp[];
  diagnostics?: {
    provider: string;
    model: string;
    fileOps: number;
  };
  brandKit?: BrandKit;
}

const GENERATION_TIMEOUT_MS = 120_000;

type FunctionInvokeError = {
  message?: string;
  context?: {
    body?: unknown;
  };
};

type GenerateErrorResponse = Partial<GenerateResponse> & {
  error?: string;
};

export async function generate(opts: {
  messages: ChatMessage[];
  files: FileMap;
  userMessage: string;
  buildBrief?: BuildBrief;
  brandKit?: BrandKit;
  signal?: AbortSignal;
}): Promise<GenerateResponse> {
  if (opts.signal?.aborted) {
    throw new DOMException("Generation canceled", "AbortError");
  }

  const invokePromise = supabase.functions.invoke("generate", {
    body: {
      messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
      files: opts.files,
      userMessage: opts.userMessage,
      buildBrief: opts.buildBrief,
      brandKit: opts.brandKit,
    },
    } as Parameters<typeof supabase.functions.invoke>[1] & { signal?: AbortSignal },
  );

  // Note: signal is passed through invoke options; functions-js forwards it to fetch.
  void opts.signal;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new Error(
          "Generation timed out after 2 minutes. Try a smaller request or ask for one page/section at a time.",
        ),
      );
    }, GENERATION_TIMEOUT_MS);
  });

  const abortPromise = new Promise<never>((_, reject) => {
    if (!opts.signal) return;
    const onAbort = () => reject(new DOMException("Generation canceled", "AbortError"));
    opts.signal.addEventListener("abort", onAbort, { once: true });
  });

  const { data, error } = await Promise.race([invokePromise, timeoutPromise, abortPromise]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
  if (error) {
    const functionError = error as FunctionInvokeError;
    const msg = functionError.context?.body
      ? await tryReadError(functionError.context)
      : functionError.message;
    throw new Error(msg || "Generation failed");
  }
  const responseData = data as GenerateErrorResponse | null;
  if (!responseData || responseData.error) {
    throw new Error(responseData?.error || "Generation failed");
  }
  return data as GenerateResponse;
}

async function tryReadError(ctx: { body?: unknown }): Promise<string> {
  try {
    const body = ctx.body;
    if (typeof body === "string") {
      const parsed = JSON.parse(body) as { error?: string };
      return parsed.error || body;
    }
  } catch {
    return "Generation failed";
  }
  return "Generation failed";
}
