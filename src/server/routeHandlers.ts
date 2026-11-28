import type { Request, Response } from 'express';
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
  reverseGeocodeCoordinates,
  UpstreamApiError,
} from './googleMapsService.ts';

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

/** Handles POST /api/environment to fetch unified air quality, weather, inversion, and sanctuary telemetry. */
export async function handleEnvironment(req: Request, res: Response): Promise<void> {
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
}

/** Handles POST /api/geocode to resolve a city or street address into coordinates. */
export async function handleGeocode(req: Request, res: Response): Promise<void> {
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
}

/** Handles POST /api/advisor/plan to generate a tailored household action plan. */
export async function handleAdvisorPlan(req: Request, res: Response): Promise<void> {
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
}

/** Handles POST /api/advisor/ask to answer grounded community air quality questions. */
export async function handleAdvisorAsk(req: Request, res: Response): Promise<void> {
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
}

/** Handles POST /api/advisor/tts to synthesize a WAV audio briefing with browser speech fallback. */
export async function handleAdvisorTts(req: Request, res: Response): Promise<void> {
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
}
