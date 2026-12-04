import type {
  AnalysisResult,
  AnalysisSummary,
  AnalysisStatus,
  FlowStatus,
  HistoryStats,
  PublicConfig,
  Stage,
  StorageHealth,
  StoredAnalysis,
} from "./types";

export interface AnalyzeApiData {
  id: string;
  status: FlowStatus;
  result: AnalysisResult;
  storage: {
    driver: "postgres" | "memory";
    stored: boolean;
    warning: string | null;
  };
}

export interface HistoryApiData {
  items: AnalysisSummary[];
  total: number;
  stats: HistoryStats;
  storage: StorageHealth;
  filters: {
    status: AnalysisStatus | "all";
    query: string;
    limit: number;
  };
}

export interface AnalysisDetailApiData {
  analysis: StoredAnalysis;
  storage: {
    driver: "postgres" | "memory";
    persistent: boolean;
  };
}

export interface HealthApiData {
  service: string;
  version: string;
  description: string;
  status: "ok" | "degraded";
  time: string;
  uptimeSeconds: number;
  checks: Record<string, { status: "pass" | "warn" | "fail"; detail: string }>;
  storage: StorageHealth;
  config: PublicConfig;
  safety: {
    bypassesAccessControls: boolean;
    executesJavaScript: boolean;
    collectsCredentials: boolean;
    storesCookies: boolean;
  };
  limits: {
    rateLimitWindowSeconds: number;
    requestTimeoutMs: number;
    analysisBudgetMs: number;
    maxRedirects: number;
    maxResponseBytes: number;
  };
}

export interface StreamStart {
  type: "start";
  id: string;
  createdAt: string;
  storage: { driver: "postgres" | "memory"; persistent: boolean; warning: string | null };
}

export interface StreamStage {
  type: "stage";
  stage: Stage;
}

export interface StreamComplete {
  type: "complete";
  id: string;
  result: AnalysisResult;
}

export interface StreamError {
  type: "error";
  requestId: string;
  error: { code: string; message: string };
}

export type StreamEvent = StreamStart | StreamStage | StreamComplete | StreamError;
