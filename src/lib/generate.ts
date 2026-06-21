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

export async function generate(opts: {
  messages: ChatMessage[];
  files: FileMap;
  userMessage: string;
  buildBrief?: BuildBrief;
  brandKit?: BrandKit;
}): Promise<GenerateResponse> {
  const { data, error } = await supabase.functions.invoke("generate", {
    body: {
      messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
      files: opts.files,
      userMessage: opts.userMessage,
      buildBrief: opts.buildBrief,
      brandKit: opts.brandKit,
    },
  });
  if (error) {
    const msg = (error as any).context?.body
      ? await tryReadError((error as any).context)
      : error.message;
    throw new Error(msg || "Generation failed");
  }
  if (!data || (data as any).error) {
    throw new Error((data as any)?.error || "Generation failed");
  }
  return data as GenerateResponse;
}

async function tryReadError(ctx: any): Promise<string> {
  try {
    const body = ctx.body;
    if (typeof body === "string") {
      const j = JSON.parse(body);
      return j.error || body;
    }
  } catch {}
  return "Generation failed";
}
