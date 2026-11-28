import express, { type NextFunction, type Request, type Response } from 'express';
import { TtlCache } from './cache.ts';
import { getMapsApiKey } from './googleMapsService.ts';
import {
  handleAdvisorAsk,
  handleAdvisorPlan,
  handleAdvisorTts,
  handleEnvironment,
  handleGeocode,
} from './routeHandlers.ts';

const RATE_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS_PER_WINDOW = 60;

export interface ApiRouterOptions {
  maxRequestsPerWindow?: number;
}

function createRateLimiter(maxRequests: number) {
  const ipRequestLog = new TtlCache<number[]>(500, RATE_WINDOW_MS);

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const timestamps = (ipRequestLog.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before refreshing.',
        isQuotaExceeded: false,
      });
      return;
    }
    timestamps.push(now);
    ipRequestLog.set(ip, timestamps, RATE_WINDOW_MS);
    next();
  };
}

/** Creates the Express API router with bounded sliding-window rate limiting and modular handlers. */
export function createApiRouter(options: ApiRouterOptions = {}): express.Router {
  const router = express.Router();
  const maxRequests = options.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS_PER_WINDOW;

  router.use(createRateLimiter(maxRequests));

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  router.get('/config/maps', (_req: Request, res: Response) => {
    res.json({ apiKey: getMapsApiKey() });
  });

  router.post('/environment', handleEnvironment);
  router.post('/geocode', handleGeocode);
  router.post('/advisor/plan', handleAdvisorPlan);
  router.post('/advisor/ask', handleAdvisorAsk);
  router.post('/advisor/tts', handleAdvisorTts);

  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return router;
}
