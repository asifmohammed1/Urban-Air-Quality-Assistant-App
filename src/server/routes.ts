import express, { type NextFunction, type Request, type Response } from 'express';
import {
  analyzeForecastWindows,
  assessWinterInversionRisk,
  getPrimaryAqiContext,
} from '../shared/airQualityModel.ts';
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
import {
  actionPlanRequestSchema,
  advisorChatSchema,
  coordinatesSchema,
  geocodeQuerySchema,
  ttsRequestSchema,
} from './validation.ts';

const RATE_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS_PER_WINDOW = 60;

export interface ApiRouterOptions {
  maxRequestsPerWindow?: number;
}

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

      const inversionRisk = assessWinterInversionRisk(weather, airQuality);
      const forecastWindows = analyzeForecastWindows(
        aqForecastBundle.points,
        wxForecast,
        aqForecastBundle.scale
      );

      res.json({
        resolvedAddress,
        airQuality,
        weather,
        inversionRisk,
        forecastWindows,
        sanctuaries,
      });
    } catch (error) {
      if (error instanceof UpstreamApiError) {
        res.status(error.status >= 400 && error.status < 600 ? error.status : 502).json({
          error: error.message,
          isQuotaExceeded: error.isQuotaExceeded,
        });
        return;
      }
      console.error('[ClearHearth] /api/environment error:', error);
      res.status(500).json({ error: 'Unable to fetch environmental telemetry.', isQuotaExceeded: false });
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
      if (error instanceof UpstreamApiError) {
        res.status(error.status).json({
          error: error.message,
          isQuotaExceeded: error.isQuotaExceeded,
        });
        return;
      }
      console.error('[ClearHearth] /api/geocode error:', error);
      res.status(500).json({ error: 'Geocoding request failed.' });
    }
  });

  router.post('/advisor/plan', async (req: Request, res: Response) => {
    const parsed = actionPlanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid household or telemetry parameters.' });
      return;
    }

    try {
      const plan = await generateHouseholdActionPlan(parsed.data);
      res.json(plan);
    } catch (error) {
      console.error('[ClearHearth] /api/advisor/plan error:', error);
      res.status(500).json({ error: 'Unable to generate household action plan.' });
    }
  });

  router.post('/advisor/ask', async (req: Request, res: Response) => {
    const parsed = advisorChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a question between 2 and 600 characters.' });
      return;
    }

    try {
      const answer = await askAirAdvisor(parsed.data);
      res.json(answer);
    } catch (error) {
      console.error('[ClearHearth] /api/advisor/ask error:', error);
      res.status(500).json({ error: 'Advisor query failed.' });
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

  return router;
}
