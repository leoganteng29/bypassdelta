export type FlowStatus =
  | "complete"
  | "needs_user_action"
  | "blocked"
  | "expired"
  | "error";

export type AnalysisStatus = FlowStatus | "running";

export type StageStatus = FlowStatus | "ok" | "redirect";

export type StageKind = "analysis" | "request" | "redirect" | "terminal" | "inspection";

export type TokenFormat =
  | "empty"
  | "uuid"
  | "jwt"
  | "hex"
  | "base64url"
  | "alphanumeric"
  | "opaque";

export interface QueryParamInspection {
  key: string;
  valueLength: number;
  sensitive: boolean;
  maskedValue: string;
  pattern: string;
}

export interface UrlAnalysis {
  originalLength: number;
  normalizedRedacted: string;
  protocol: "http:" | "https:";
  host: string;
  port: string;
  path: string;
  queryParamCount: number;
  queryParams: QueryParamInspection[];
  hashPresent: boolean;
  flags: {
    isIpLiteral: boolean;
    nonStandardPort: boolean;
    hasUserInfo: boolean;
    longUrl: boolean;
    unicodeHost: boolean;
    punycodeHost: boolean;
    sensitiveParamCount: number;
  };
}

export interface TokenInspection {
  present: boolean;
  paramName: string | null;
  length: number;
  format: TokenFormat;
  entropyBitsPerChar: number;
  masked: string;
  notes: string[];
  decoded: false;
  decryptionAttempted: false;
}

export interface ProtectionSignal {
  detected: boolean;
  manualRequired: boolean;
  blocked: boolean;
  reasons: string[];
  signals: {
    captcha: boolean;
    cloudflareChallenge: boolean;
    loginForm: boolean;
    verificationText: boolean;
    authStatus: boolean;
    rateLimited: boolean;
  };
}

export interface ClientAppInfo {
  detected: boolean;
  title: string | null;
  frameworkHints: string[];
  scriptCount: number;
  bundlesScanned: number;
  bundlesTruncated: boolean;
  endpoints: string[];
  apiHosts: string[];
  notes: string[];
}

export interface Stage {
  index: number;
  kind: StageKind;
  at: string;
  url: string;
  host: string;
  status: StageStatus;
  message: string;
  httpStatus?: number;
  location?: string | null;
  durationMs?: number;
  contentType?: string;
  title?: string | null;
  protection?: ProtectionSignal;
  clientApp?: ClientAppInfo;
  findings?: string[];
}

export interface RedirectHop {
  index: number;
  from: string;
  to: string;
  statusCode: number;
  evidence: "http" | "meta_refresh" | "inline_script";
}

export interface ProviderHint {
  name: string;
  confidence: "host" | "title" | "host+title";
  evidence: string;
}

export interface ManualAction {
  required: boolean;
  code: string | null;
  reason: string | null;
  instructions: string[];
}

export interface AnalysisError {
  code: string;
  message: string;
  stageIndex?: number;
  retryable: boolean;
}

export interface AnalysisLimits {
  timeoutMs: number;
  totalBudgetMs: number;
  maxRedirects: number;
  maxResponseBytes: number;
  allowedDomains: string[];
  clientBundleScan: boolean;
}

export interface AnalysisResult {
  id: string;
  createdAt: string;
  finishedAt: string;
  durationMs: number;
  inputUrlRedacted: string;
  host: string;
  status: FlowStatus;
  statusReason: string;
  urlAnalysis: UrlAnalysis;
  tokenInspection: TokenInspection;
  provider: ProviderHint | null;
  stages: Stage[];
  redirects: RedirectHop[];
  finalUrlRedacted: string | null;
  finalUrlKnown: boolean;
  manualAction: ManualAction;
  protection: {
    detected: boolean;
    manualRequired: boolean;
    reasons: string[];
  };
  clientApp: ClientAppInfo;
  stats: {
    stageCount: number;
    redirectCount: number;
    requestCount: number;
    bytesRead: number;
    truncatedResponses: number;
  };
  errors: AnalysisError[];
  limits: AnalysisLimits;
  persistence: PersistenceInfo;
}

export interface PersistenceInfo {
  driver: "postgres" | "memory" | "unknown";
  stored: boolean;
  warning: string | null;
}

export interface AnalysisSummary {
  id: string;
  createdAt: string;
  finishedAt: string | null;
  status: AnalysisStatus;
  host: string;
  inputUrlRedacted: string;
  finalUrlRedacted: string | null;
  durationMs: number | null;
  stageCount: number;
  redirectCount: number;
  manualActionRequired: boolean;
  errorCode: string | null;
}

export interface StoredAnalysis extends AnalysisSummary {
  result: AnalysisResult | null;
}

export interface HistoryStats {
  total: number;
  completed: number;
  needsUserAction: number;
  blocked: number;
  expired: number;
  failed: number;
  running: number;
  last24h: number;
}

export interface StorageHealth {
  driver: "postgres" | "memory";
  persistent: boolean;
  connected: boolean;
  detail: string;
}

export interface PublicConfig {
  appUrl: string | null;
  nodeEnv: string;
  runtime: string;
  region: string | null;
  commit: string | null;
  allowedDomains: string[];
  timeoutMs: number;
  totalBudgetMs: number;
  maxRedirects: number;
  maxResponseBytes: number;
  maxRequestsPerMinute: number;
  clientBundleScan: boolean;
  storageDriver: "auto" | "postgres" | "memory";
  databaseConfigured: boolean;
  environment: {
    appUrl: boolean;
    database: boolean;
    allowedDomains: boolean;
  };
}

export interface ApiSuccess<T> {
  ok: true;
  requestId: string;
  data: T;
}

export interface ApiFailure {
  ok: false;
  requestId: string;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
