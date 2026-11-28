export const OPEN_FETCH_TIMEOUT_MS = 9000;

/** Composes an optional caller AbortSignal with a hard timeout AbortSignal. */
export function composeSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeoutSignal]) : signal;
}

/** Parses an upstream timestamp string safely into an ISO-8601 string or null. */
export function toSafeIsoTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Converts wind bearing degrees (0-360) into an 8-point compass cardinal label. */
export function degreesToCardinal(deg?: number): string {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return 'CALM';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

/** Maps a WMO weather interpretation code into a human-readable condition label and type. */
export function wmoCodeToCondition(code?: number): { text: string; type: string } {
  if (code === undefined || code === 0) return { text: 'Clear sky', type: 'CLEAR' };
  if (code <= 3) return { text: 'Partly cloudy', type: 'PARTLY_CLOUDY' };
  if (code === 45 || code === 48) return { text: 'Fog / Winter Haze', type: 'FOG' };
  if (code >= 51 && code <= 67) return { text: 'Rain / Drizzle', type: 'RAIN' };
  if (code >= 71 && code <= 77) return { text: 'Snow', type: 'SNOW' };
  if (code >= 80 && code <= 82) return { text: 'Rain showers', type: 'SHOWERS' };
  if (code >= 95) return { text: 'Thunderstorm', type: 'THUNDERSTORM' };
  return { text: 'Cloudy', type: 'CLOUDY' };
}
