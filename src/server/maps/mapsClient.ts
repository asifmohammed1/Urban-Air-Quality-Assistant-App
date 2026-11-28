const MAPS_ATTRIBUTION_HEADER = 'gmp_mcp_codeassist_v1_aistudio';
const REQUEST_TIMEOUT_MS = 10_000;

export class UpstreamApiError extends Error {
  readonly status: number;
  readonly isQuotaExceeded: boolean;

  constructor(message: string, status: number, isQuotaExceeded = false) {
    super(message);
    this.name = 'UpstreamApiError';
    this.status = status;
    this.isQuotaExceeded = isQuotaExceeded;
  }
}

/** Resolves the configured Google Maps Platform API key from environment variables. */
export function getMapsApiKey(): string {
  return (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
}

export function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

export function rgbToHex(color?: { red?: number; green?: number; blue?: number }): string {
  if (!color) return '#0f766e';
  const normalize = (val?: number): number => {
    if (val === undefined) return 0;
    return val <= 1 ? Math.round(val * 255) : Math.round(val);
  };
  const r = normalize(color.red).toString(16).padStart(2, '0');
  const g = normalize(color.green).toString(16).padStart(2, '0');
  const b = normalize(color.blue).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/** Sends a timeout-protected JSON request to Google Maps Platform with attribution headers. */
export async function fetchMapsJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Maps-Solution-ID': MAPS_ATTRIBUTION_HEADER,
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorMessage = `Google Maps Platform error (${response.status})`;
    let isQuotaExceeded = response.status === 429;
    try {
      const payload = (await response.json()) as { error?: { message?: string; status?: string } };
      if (payload.error?.message) errorMessage = payload.error.message;
      if (payload.error?.status === 'RESOURCE_EXHAUSTED') isQuotaExceeded = true;
    } catch {
      errorMessage = `Google Maps Platform error (${response.status})`;
    }
    throw new UpstreamApiError(errorMessage, response.status, isQuotaExceeded);
  }

  return (await response.json()) as T;
}

export function warnFallback(service: string, error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`[ClearHearth] ${service} fallback activated: ${reason}`);
}
