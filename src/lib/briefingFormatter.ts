import type { DailyWindowAnalysis, InversionRiskAssessment } from '../shared/airQualityModel.ts';

export interface BriefingContext {
  locationLabel: string;
  householdName: string;
  scaleName: string;
  aqiValue: number | undefined;
  aqiDisplay: string;
  badgeLabel: string;
  pm25: number;
  whoMultiple: string;
  maskAdvice: string;
  inversionRisk: InversionRiskAssessment;
  forecastWindows: DailyWindowAnalysis;
}

/** Formats spoken daily air quality briefing text for Gemini TTS and Web Speech synthesis. */
export function formatAudioBriefingText(ctx: BriefingContext): string {
  return [
    `ClearHearth daily air quality briefing for ${ctx.locationLabel}.`,
    `Current ${ctx.scaleName} is ${ctx.aqiValue ?? 'unavailable'}, rated ${ctx.badgeLabel}.`,
    `Fine particulate PM 2.5 is ${ctx.pm25.toFixed(1)} micrograms per cubic meter, which is ${ctx.whoMultiple} times the World Health Organization 24-hour guideline.`,
    `Winter thermal inversion risk is ${ctx.inversionRisk.severity}. ${ctx.inversionRisk.summary}`,
    ctx.forecastWindows.cleanestWindow
      ? `The cleanest outdoor window is ${ctx.forecastWindows.cleanestWindow.label}.`
      : '',
    `Guidance for ${ctx.householdName}: ${ctx.maskAdvice}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Formats a concise shareable plain-text alert card for family and neighborhood messaging. */
export function formatFamilyAlertCard(ctx: BriefingContext): string {
  return [
    `ClearHearth Air Alert — ${ctx.locationLabel}`,
    `${ctx.scaleName}: ${ctx.aqiDisplay} (${ctx.badgeLabel}) | PM2.5: ${ctx.pm25.toFixed(1)} µg/m³ (${ctx.whoMultiple}× WHO limit)`,
    `Inversion Risk: ${ctx.inversionRisk.severity} — ${ctx.inversionRisk.summary}`,
    ctx.forecastWindows.cleanestWindow
      ? `Cleanest outdoor window: ${ctx.forecastWindows.cleanestWindow.label}`
      : null,
    ctx.forecastWindows.peakSmogWindow
      ? `Peak smog trap: ${ctx.forecastWindows.peakSmogWindow.label}`
      : null,
    `Family guidance: ${ctx.maskAdvice}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Builds a WebVTT data URL caption track for the spoken briefing audio player. */
export function buildWebVttDataUrl(text: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:45.000\n${text}`)}`;
}
