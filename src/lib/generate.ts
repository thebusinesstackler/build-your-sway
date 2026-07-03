import { supabase } from "@/integrations/supabase/client";
import type { BrandKit, BuildBrief, ChatMessage, FileMap, FileOp } from "./types";

export interface GenerateResponse {
  reply: string;
  summary: string;
  fileOps: FileOp[];
  diagnostics?: {
    provider: string;
    model?: string;
    fileOps?: number;
    fallbackUsed?: boolean;
    attemptedModels?: Array<{
      model: string;
      status?: number;
      ok: boolean;
      durationMs: number;
      error?: string;
    }>;
    [key: string]: unknown;
  };
  brandKit?: BrandKit;
}

const FAST_TIMEOUT_MS = 120_000;
const AGENT_TIMEOUT_MS = 10 * 60_000;

type FunctionInvokeError = {
  message?: string;
  context?: {
    body?: unknown;
  };
};

type GenerateErrorResponse = Partial<GenerateResponse> & {
  error?: string;
};

export type GenerationMode = "fast" | "agent";

export async function generate(opts: {
  messages: ChatMessage[];
  files: FileMap;
  userMessage: string;
  buildBrief?: BuildBrief;
  brandKit?: BrandKit;
  signal?: AbortSignal;
  generationMode?: GenerationMode;
}): Promise<GenerateResponse> {
  if (opts.signal?.aborted) {
    throw new DOMException("Generation canceled", "AbortError");
  }

  const mode: GenerationMode = opts.generationMode ?? "fast";
  const fnName = mode === "agent" ? "generate-agent" : "generate";
  const timeoutMs = mode === "agent" ? AGENT_TIMEOUT_MS : FAST_TIMEOUT_MS;

  const invokePromise = supabase.functions.invoke(fnName, {
    body: {
      messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
      files: opts.files,
      userMessage: opts.userMessage,
      buildBrief: opts.buildBrief,
      brandKit: opts.brandKit,
      generationMode: mode,
    },
  });

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new Error(
          mode === "agent"
            ? `Agent run timed out after ${Math.round(timeoutMs / 60_000)} minutes. Try a smaller scope or split the task.`
            : "Generation timed out after 2 minutes. Try a smaller request or ask for one page/section at a time.",
        ),
      );
    }, timeoutMs);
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
