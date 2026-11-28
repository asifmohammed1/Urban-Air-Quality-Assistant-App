import express, { type NextFunction, type Request, type Response } from 'express';
import {
  analyzeForecastWindows,
  assessWinterInversionRisk,
  getPrimaryAqiContext,
} from '../shared/airQualityModel.ts';
import {
  actionPlanRequestSchema,
  advisorChatSchema,
  coordinatesSchema,
  geocodeQuerySchema,
  ttsRequestSchema,
} from '../shared/validation.ts';
import { TtlCache } from './cache.ts';
import {
  askAirAdvisor,
  generateHouseholdActionPlan,
  synthesizeBriefingAudio,
} from './geminiService.ts';
import {
  fetchAirQualityForecast,
  fetchCurrentAirQuality,
  fetchCurrentWeather,
  fetchHourlyWeatherForecast,
  fetchNearbyCleanSanctuaries,
  forwardGeocodeAddress,
  getMapsApiKey,
  reverseGeocodeCoordinates,
  UpstreamApiError,
} from './googleMapsService.ts';

const RATE_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS_PER_WINDOW = 60;

export interface ApiRouterOptions {
  maxRequestsPerWindow?: number;
}

function sendRouteError(
  res: Response,
  route: string,
  error: unknown,
  fallbackMessage: string
): void {
  if (error instanceof UpstreamApiError) {
    const status = error.status >= 400 && error.status < 600 ? error.status : 502;
    res.status(status).json({ error: error.message, isQuotaExceeded: error.isQuotaExceeded });
    return;
  }
  console.error(`[ClearHearth] ${route} error:`, error);
  res.status(500).json({ error: fallbackMessage, isQuotaExceeded: false });
}

/** Creates the Express API router with bounded sliding-window rate limiting and Zod validation. */
export function createApiRouter(options: ApiRouterOptions = {}): express.Router {
  const router = express.Router();
  const maxRequests = options.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS_PER_WINDOW;
  const ipRequestLog = new TtlCache<number[]>(500, RATE_WINDOW_MS);

  const rateLimitMiddleware = (req: Request, res: Response, next: NextFunction): void => {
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

  router.use(rateLimitMiddleware);

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  router.get('/config/maps', (_req: Request, res: Response) => {
    res.json({ apiKey: getMapsApiKey() });
  });

  router.post('/environment', async (req: Request, res: Response) => {
    const parsed = coordinatesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid coordinates provided.' });
      return;
    }

    const coords = parsed.data;
    try {
      const [airQuality, weather, wxForecast, sanctuaries, resolvedAddress] = await Promise.all([
        fetchCurrentAirQuality(coords),
        fetchCurrentWeather(coords),
        fetchHourlyWeatherForecast(coords),
        fetchNearbyCleanSanctuaries(coords),
        reverseGeocodeCoordinates(coords),
      ]);

      const { scale: currentScale } = getPrimaryAqiContext(airQuality);
      const aqForecastBundle = await fetchAirQualityForecast(coords, currentScale).catch(() => ({
        points: [],
        scale: currentScale,
      }));

      res.json({
        resolvedAddress,
        airQuality,
        weather,
        inversionRisk: assessWinterInversionRisk(weather, airQuality),
        forecastWindows: analyzeForecastWindows(
          aqForecastBundle.points,
          wxForecast,
          aqForecastBundle.scale
        ),
        sanctuaries,
      });
    } catch (error) {
      sendRouteError(res, '/api/environment', error, 'Unable to fetch environmental telemetry.');
    }
  });

  router.post('/geocode', async (req: Request, res: Response) => {
    const parsed = geocodeQuerySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid city or address (2-200 characters).' });
      return;
    }

    try {
      const location = await forwardGeocodeAddress(parsed.data.address);
      if (!location) {
        res.status(404).json({ error: 'Location not found. Try a city name or street address.' });
        return;
      }
      res.json(location);
    } catch (error) {
      sendRouteError(res, '/api/geocode', error, 'Geocoding request failed.');
    }
  });

  router.post('/advisor/plan', async (req: Request, res: Response) => {
    const parsed = actionPlanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid household or telemetry parameters.' });
      return;
    }

    try {
      res.json(await generateHouseholdActionPlan(parsed.data));
    } catch (error) {
      sendRouteError(res, '/api/advisor/plan', error, 'Unable to generate household action plan.');
    }
  });

  router.post('/advisor/ask', async (req: Request, res: Response) => {
    const parsed = advisorChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a question between 2 and 600 characters.' });
      return;
    }

    try {
      res.json(await askAirAdvisor(parsed.data));
    } catch (error) {
      sendRouteError(res, '/api/advisor/ask', error, 'Advisor query failed.');
    }
  });

  router.post('/advisor/tts', async (req: Request, res: Response) => {
    const parsed = ttsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Briefing text must be between 10 and 1500 characters.' });
      return;
    }

    try {
      const audioBase64 = await synthesizeBriefingAudio(parsed.data.text);
      if (!audioBase64) {
        res.json({ fallbackSpeech: true, text: parsed.data.text });
        return;
      }
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch {
      res.json({ fallbackSpeech: true, text: parsed.data.text });
    }
  });

  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return router;
}
