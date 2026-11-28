import { GoogleGenAI, Type, type Schema } from '@google/genai';
import {
  sanitizeExternalUrl,
  type ActionPlanInput,
  type AdvisorAnswer,
  type AdvisorPlan,
  type AdvisorQuestionInput,
  type GroundedSourceLink,
} from '../shared/airQualityModel.ts';
import { buildAdaptiveActionPlan, buildAdaptiveAdvisorAnswer } from '../shared/fallbackAdvisor.ts';
import { advisorPlanPayloadSchema } from '../shared/validation.ts';
import { TtlCache } from './cache.ts';

const planCache = new TtlCache<AdvisorPlan>(100, 15 * 60 * 1000);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGroundedSources(
  chunks: ReadonlyArray<unknown>,
  kind: 'web' | 'maps'
): GroundedSourceLink[] {
  const sources: GroundedSourceLink[] = [];
  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const record = chunk as Record<string, unknown>;
    const nested = record[kind];
    if (!nested || typeof nested !== 'object') continue;
    const entry = nested as Record<string, unknown>;
    const rawUri = typeof entry.uri === 'string' ? entry.uri : undefined;
    const safeUri = sanitizeExternalUrl(rawUri);
    if (!safeUri) continue;
    const defaultTitle = kind === 'maps' ? 'View on Google Maps' : safeUri;
    const title =
      typeof entry.title === 'string' && entry.title.trim() ? entry.title : defaultTitle;
    sources.push({ title, uri: safeUri, kind });
  }
  return sources;
}

const ACTION_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    headline: { type: Type.STRING },
    winterSmogSummary: { type: Type.STRING },
    dailyRoutines: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          timeWindow: { type: Type.STRING },
          title: { type: Type.STRING },
          guidance: { type: Type.STRING },
          emissionImpact: { type: Type.STRING },
          exposureImpact: { type: Type.STRING },
          priority: { type: Type.STRING, enum: ['critical', 'recommended', 'optional'] },
        },
        required: [
          'timeWindow',
          'title',
          'guidance',
          'emissionImpact',
          'exposureImpact',
          'priority',
        ],
      },
    },
    indoorHacks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          mechanism: { type: Type.STRING },
          actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
          directImpact: { type: Type.STRING },
          estimatedCostTier: { type: Type.STRING, enum: ['Free', 'Low-Cost', 'Upgrade'] },
        },
        required: ['title', 'mechanism', 'actionSteps', 'directImpact', 'estimatedCostTier'],
      },
    },
    sustainableSwaps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          currentHabit: { type: Type.STRING },
          sustainableAlternative: { type: Type.STRING },
          directHealthBenefit: { type: Type.STRING },
          emissionReduction: { type: Type.STRING },
          feasibilityNote: { type: Type.STRING },
        },
        required: [
          'currentHabit',
          'sustainableAlternative',
          'directHealthBenefit',
          'emissionReduction',
          'feasibilityNote',
        ],
      },
    },
    communityAction: { type: Type.STRING },
  },
  required: [
    'headline',
    'winterSmogSummary',
    'dailyRoutines',
    'indoorHacks',
    'sustainableSwaps',
    'communityAction',
  ],
};

/** Generates a structured, Zod-validated household action plan using Gemini with adaptive fallback. */
export async function generateHouseholdActionPlan(input: ActionPlanInput): Promise<AdvisorPlan> {
  const activeScale = input.aqiScale ?? 'uaqi';
  const cacheKey = JSON.stringify({
    loc: input.locationName,
    aqi: Math.round(input.currentAqi),
    scale: activeScale,
    pm25: Math.round(input.pm25UgM3),
    inv: input.inversionSeverity,
    prof: input.householdProfile,
  });

  const cached = planCache.get(cacheKey);
  if (cached) return cached;

  const ai = getGeminiClient();
  if (!ai) return buildAdaptiveActionPlan(input);

  const aqiDescription =
    activeScale === 'us_epa'
      ? `US EPA AQI: ${input.currentAqi} (${input.currentCategory}) — 0 = good, 500 = hazardous`
      : `Universal AQI: ${input.currentAqi} (${input.currentCategory}) — 100 = cleanest, 0 = poorest`;

  const prompt = [
    'You are ClearHearth, an environmental health & low-emission family advisor specializing in winter smog.',
    `LOCATION: ${input.locationName} | ${aqiDescription} | Dominant: ${input.dominantPollutant.toUpperCase()}`,
    `POLLUTANTS & WEATHER: PM2.5 ${input.pm25UgM3.toFixed(1)} µg/m³ (WHO 24h limit: 15), NO2 ${input.no2Ppb.toFixed(1)}, Temp ${input.temperatureC.toFixed(1)}°C, Wind ${input.windSpeedKmh.toFixed(1)} km/h`,
    `INVERSION: ${input.inversionSeverity} — ${input.inversionSummary}`,
    `WINDOWS: Cleanest ${input.cleanestWindowLabel ?? 'Midday'} | Peak Smog ${input.peakSmogWindowLabel ?? 'Evening'}`,
    `HOUSEHOLD: ${input.householdProfile.householdName} (${input.householdProfile.householdSize} people, ${input.householdProfile.homeSizeSqM} m²), Sensitive: ${input.householdProfile.sensitiveGroups.join(', ') || 'None'}, Commute: ${input.householdProfile.commuteMode} (${input.householdProfile.dailyCommuteKm} km/day), Heating: ${input.householdProfile.heatingSource}, Filtration: ${input.householdProfile.filtrationLevel}`,
    'Create 4 time-windowed Daily Routines, 3 Indoor Air Quality Hacks with CADR/PM2.5 reduction numbers, 3 Sustainable Swaps quantifying CO2e/NOx saved and health benefit, and 1 community action.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'Respond strictly with valid JSON matching the schema. Keep strings concise, specific, and grounded in environmental health science.',
        responseMimeType: 'application/json',
        responseSchema: ACTION_PLAN_SCHEMA,
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) return buildAdaptiveActionPlan(input);

    const validated = advisorPlanPayloadSchema.safeParse(JSON.parse(rawText));
    if (!validated.success) {
      console.warn('[ClearHearth] Gemini plan failed schema validation; using adaptive fallback.');
      return buildAdaptiveActionPlan(input);
    }

    const result: AdvisorPlan = { ...validated.data, generatedAt: new Date().toISOString() };
    planCache.set(cacheKey, result);
    return result;
  } catch (error) {
    console.warn(
      `[ClearHearth] Action plan fallback activated: ${error instanceof Error ? error.message : String(error)}`
    );
    return buildAdaptiveActionPlan(input);
  }
}

/** Answers family and community air quality questions with Google Search or Google Maps grounding. */
export async function askAirAdvisor(params: AdvisorQuestionInput): Promise<AdvisorAnswer> {
  const ai = getGeminiClient();
  if (!ai) return buildAdaptiveAdvisorAnswer(params);

  try {
    if (params.mode === 'maps_sanctuaries') {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find indoor clean-air sanctuaries (libraries, museums, community centers) and low-emission transit hubs near ${params.locationName} for a family (${params.householdSummary}) during urban smog (PM2.5: ${params.pm25UgM3.toFixed(1)} µg/m³). Question: ${params.question}`,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: { latitude: params.coordinates.lat, longitude: params.coordinates.lng },
            },
          },
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      return {
        markdown: response.text ?? buildAdaptiveAdvisorAnswer(params).markdown,
        sources: extractGroundedSources(chunks, 'maps'),
      };
    }

    const aqiLabel = params.aqiScale === 'us_epa' ? 'US EPA AQI' : 'UAQI';
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Location: ${params.locationName} (${aqiLabel} ${params.currentAqi}, PM2.5 ${params.pm25UgM3.toFixed(1)} µg/m³). Household: ${params.householdSummary}. Question: ${params.question}. Provide concise, evidence-based guidance for navigating winter smog.`,
      config: { tools: [{ googleSearch: {} }] },
    });

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    return {
      markdown: response.text ?? buildAdaptiveAdvisorAnswer(params).markdown,
      sources: extractGroundedSources(chunks, 'web'),
    };
  } catch (error) {
    console.warn(
      `[ClearHearth] Advisor Q&A fallback activated: ${error instanceof Error ? error.message : String(error)}`
    );
    return buildAdaptiveAdvisorAnswer(params);
  }
}

/** Synthesizes a spoken WAV audio briefing via Gemini TTS, returning null when unavailable. */
export async function synthesizeBriefingAudio(text: string): Promise<string | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text,
              speechMetadata: { style: 'Warm, calm, reassuring family health advisor' },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
        },
      },
    });

    return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
  } catch (error) {
    console.warn(
      `[ClearHearth] TTS fallback activated: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
}
