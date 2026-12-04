export class ApiClientError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: unknown;

  constructor(message: string, code: string, httpStatus: number, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

interface Envelope<T> {
  ok: boolean;
  requestId?: string;
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
}

export async function fetchApi<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  let payload: Envelope<T> | null = null;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    throw new ApiClientError(
      "The server returned a non-JSON response.",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  if (!response.ok || !payload?.ok) {
    throw new ApiClientError(
      payload?.error?.message ?? "The request failed.",
      payload?.error?.code ?? `HTTP_${response.status}`,
      response.status,
      payload?.error?.details,
    );
  }

  return payload.data as T;
}
