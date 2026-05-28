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

export interface Task {
  id: string;
  prompt: string;
  status: "pending" | "running" | "done" | "failed";
  summary?: string;
  error?: string;
  filesBefore: FileMap;
  filesAfter?: FileMap;
  fileOps?: FileOp[];
  createdAt: number;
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
  createdAt: number;
  updatedAt: number;
}
