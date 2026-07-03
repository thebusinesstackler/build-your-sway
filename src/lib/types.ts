export type Role = "user" | "assistant" | "system";

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
}

export interface FileMap {
  [path: string]: string;
}

export interface GenerationDiagnostics {
  provider?: string;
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
}

export interface Task {
  id: string;
  prompt: string;
  status: "pending" | "running" | "done" | "failed";
  summary?: string;
  error?: string;
  filesBefore: FileMap;
  filesAfter?: FileMap;
  fileOps?: FileOp[];
  diagnostics?: GenerationDiagnostics;
  createdAt: number;
}

export interface BuildBrief {
  businessName?: string;
  audience?: string;
  goal?: string;
  vibe?: string;
  siteType?: string;
}

export interface BrandKit {
  voice: string;
  colors: string[];
  fonts: string;
  buttonStyle: string;
  visualDirection: string;
  animationStyle: string;
}

export type FileOp =
  | { type: "write"; path: string; content: string }
  | { type: "delete"; path: string };

export interface Project {
  id: string;
  name: string;
  description: string;
  files: FileMap;
  messages: ChatMessage[];
  tasks: Task[];
  thumbnail?: string; // data URL, captured from the preview iframe
  siteUrl?: string; // homepage URL discovered for imported repos
  screenshotUrl?: string; // microlink screenshot of siteUrl
  envFilesFound?: string[]; // .env* paths that came in from the repo
  githubOwner?: string;
  githubRepo?: string;
  buildBrief?: BuildBrief; // structured intake used to strengthen the first prompt
  brandKit?: BrandKit; // generated brand system reused across future edits
  createdAt: number;
  updatedAt: number;
}
