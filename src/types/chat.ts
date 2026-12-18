export type ReasoningMode = 'instant' | 'balanced' | 'deep';

export interface WebsitePreview {
  kind: 'html' | 'url';
  title: string;
  html?: string;
  url?: string;
  screenshotDataUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  thoughts?: string;
  status?: string;
  progress?: number;
  createdAt: number;
  mode?: ReasoningMode;
  preview?: WebsitePreview;
  error?: string;
  stopped?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  mode: ReasoningMode;
  pinned?: boolean;
  messages: ChatMessage[];
}

export type ActiveSection = 'chat' | 'overview' | 'subscription';
