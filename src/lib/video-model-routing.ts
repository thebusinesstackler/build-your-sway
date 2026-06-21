export type VideoRepoPlan = "video-repo" | "video-repo-pro";
export type VideoGenerationIntent = "draft" | "cut-scene" | "final" | "premium";
export type VideoInputMode = "text-to-video" | "image-to-video" | "start-end-to-video";
export type VideoResolution = "480p" | "720p" | "1080p";

export interface VideoModelRoute {
  id: string;
  provider: "wavespeed" | "sora";
  model: string;
  label: string;
  intent: VideoGenerationIntent;
  inputMode: VideoInputMode;
  defaultResolution: VideoResolution;
  defaultDurationSeconds: number;
  useFor: string;
  costControl: string;
}

export const VIDEO_MODEL_ROUTES: Record<VideoGenerationIntent, VideoModelRoute> = {
  draft: {
    id: "wavespeed-ltx-spicy-draft",
    provider: "wavespeed",
    model: "wavespeed-ai/ltx-2.3-spicy/image-to-video",
    label: "Budget draft",
    intent: "draft",
    inputMode: "image-to-video",
    defaultResolution: "480p",
    defaultDurationSeconds: 5,
    useFor: "Fast, low-cost preview clips generated from a keyframe image.",
    costControl: "Use before any final render; keep clips short and ask users to approve the shot before upscaling.",
  },
  "cut-scene": {
    id: "wavespeed-vidu-q3-pro-cut-scene",
    provider: "wavespeed",
    model: "vidu/q3-pro/start-end-to-video",
    label: "Cut-scene transition",
    intent: "cut-scene",
    inputMode: "start-end-to-video",
    defaultResolution: "720p",
    defaultDurationSeconds: 5,
    useFor: "Smooth transitions between approved start and end keyframes.",
    costControl: "Generate two keyframes first, then animate only approved transitions.",
  },
  final: {
    id: "wavespeed-wan-25-final",
    provider: "wavespeed",
    model: "alibaba/wan-2.5/image-to-video",
    label: "Pro final render",
    intent: "final",
    inputMode: "image-to-video",
    defaultResolution: "720p",
    defaultDurationSeconds: 5,
    useFor: "Higher-quality final scene renders after the user approves the cheaper draft.",
    costControl: "Reserve for Video Repo Pro or final exports, not every draft attempt.",
  },
  premium: {
    id: "sora-premium-confirmed",
    provider: "sora",
    model: "sora",
    label: "Premium cinematic fallback",
    intent: "premium",
    inputMode: "text-to-video",
    defaultResolution: "1080p",
    defaultDurationSeconds: 5,
    useFor: "Opt-in cinematic renders only when a user explicitly accepts the higher cost.",
    costControl: "Never use as default; require a confirmation step with an estimated cost.",
  },
};

export function getVideoModelRoute(plan: VideoRepoPlan, intent: VideoGenerationIntent): VideoModelRoute {
  if (plan === "video-repo" && intent === "final") return VIDEO_MODEL_ROUTES.draft;
  if (plan === "video-repo" && intent === "premium") return VIDEO_MODEL_ROUTES.draft;
  return VIDEO_MODEL_ROUTES[intent];
}

export function getRecommendedVideoWorkflow(plan: VideoRepoPlan): VideoModelRoute[] {
  return plan === "video-repo"
    ? [VIDEO_MODEL_ROUTES.draft, VIDEO_MODEL_ROUTES["cut-scene"]]
    : [VIDEO_MODEL_ROUTES.draft, VIDEO_MODEL_ROUTES["cut-scene"], VIDEO_MODEL_ROUTES.final];
}
