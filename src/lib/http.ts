const DEFAULT_HTTP_TIMEOUT_MS = 12_000;

export class HttpFetchError extends Error {
  readonly status: number;
  readonly isQuotaExceeded: boolean;

  constructor(message: string, status: number, isQuotaExceeded = false) {
    super(message);
    this.name = 'HttpFetchError';
    this.status = status;
    this.isQuotaExceeded = isQuotaExceeded;
  }
}

function buildRequestSignal(callerSignal?: AbortSignal | null): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS);
  if (!callerSignal) return timeoutSignal;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([callerSignal, timeoutSignal])
    : callerSignal;
}

/** Fetches JSON safely with timeout protection and clear error reporting for non-JSON HTML error pages. */
export async function safeFetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    signal: buildRequestSignal(init?.signal),
  });
  const contentType = response.headers.get('content-type') || '';
  const rawText = await response.text();

  if (!contentType.includes('application/json') && rawText.trim().startsWith('<')) {
    throw new HttpFetchError(
      `Service temporarily returned an HTML response (HTTP ${response.status}). Please retry.`,
      response.status
    );
  }

  let parsed: unknown = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new HttpFetchError(
        `Received unreadable server response (HTTP ${response.status}). Please retry.`,
        response.status
      );
    }
  }

  if (!response.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      error?: string;
      isQuotaExceeded?: boolean;
    };
    const isQuotaExceeded = Boolean(errObj.isQuotaExceeded);
    if (isQuotaExceeded && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    throw new HttpFetchError(
      errObj.error || `Request failed with status ${response.status}.`,
      response.status,
      isQuotaExceeded
    );
  }

  return parsed as T;
}
