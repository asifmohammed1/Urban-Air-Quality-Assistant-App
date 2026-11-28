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

export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(input, init);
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
