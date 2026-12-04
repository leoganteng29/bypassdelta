export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: unknown;

  constructor(code: string, message: string, httpStatus = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export class SsrfError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 403);
    this.name = "SsrfError";
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return new AppError("TIMEOUT", "The upstream request exceeded the configured timeout.", 504);
    }
    return new AppError("INTERNAL_ERROR", "An unexpected error occurred.", 500);
  }
  return new AppError("INTERNAL_ERROR", "An unexpected error occurred.", 500);
}

export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  return (error as Error & { code?: string }).code === "ABORT_ERR";
}
