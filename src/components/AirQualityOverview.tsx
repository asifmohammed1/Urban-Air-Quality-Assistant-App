import { useState } from 'react';
import { Loader2, ShieldAlert, Volume2 } from 'lucide-react';
import { getAqiBadgeStyle } from '../lib/aqiTheme.ts';
import { safeFetchJson } from '../lib/http.ts';
import {
  getAqiSeverityMeta,
  getPrimaryAqiContext,
  WHO_24H_PM25_LIMIT,
  type EnvironmentTelemetry,
  type HouseholdProfile,
} from '../shared/airQualityModel.ts';
import { AqiForecastChart } from './AqiForecastChart.tsx';
import { InversionDiagnosticCard } from './InversionDiagnosticCard.tsx';
import { SectionCard } from './ui/SectionCard.tsx';

interface AirQualityOverviewProps {
  locationLabel: string;
  telemetry: EnvironmentTelemetry | null;
  profile: HouseholdProfile;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function AirQualityOverview({
  locationLabel,
  telemetry,
  profile,
  isLoading,
  error,
  onRetry,
}: AirQualityOverviewProps) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isSpeakingLocal, setIsSpeakingLocal] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  if (isLoading && !telemetry) {
    return (
      <section
        id="conditions"
        aria-label="Current air quality conditions"
        className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-2" />
          <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
        </div>
      </section>
    );
  }

  if (error && !telemetry) {
    return (
      <section
        id="conditions"
        aria-label="Air quality error"
        className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
      >
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-950">
          <h2 className="text-base font-semibold">Unable to load air quality telemetry</h2>
          <p className="mt-1 text-sm text-rose-800">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-lg bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 min-h-10 cursor-pointer"
          >
            Try Again
          </button>
        </div>
      </section>
    );
  }

  if (!telemetry) return null;

  const { airQuality, weather, inversionRisk, forecastWindows } = telemetry;
  const { metric: primaryAqi, scale } = getPrimaryAqiContext(airQuality);
  const useUsScale = scale === 'us_epa';
  const localAqi = airQuality.localAqi;
  const pm25 = airQuality.pollutants.find((p) => p.code === 'pm25')?.value ?? 0;
  const whoMultiple = (pm25 / WHO_24H_PM25_LIMIT).toFixed(1);
  const severity = getAqiSeverityMeta(primaryAqi?.aqi ?? 55, useUsScale);
  const badgeStyle = getAqiBadgeStyle(severity.level);
  const badgeLabel =
    primaryAqi?.category && primaryAqi.category !== severity.level
      ? `${severity.level} · ${primaryAqi.category}`
      : severity.level;

  const handlePlayAudioBriefing = async () => {
    if (isSpeakingLocal && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeakingLocal(false);
      return;
    }

    setIsGeneratingAudio(true);
    setAudioError(null);
    setAudioUrl(null);
    try {
      const cleanWindowText = forecastWindows.cleanestWindow
        ? `The cleanest outdoor window is ${forecastWindows.cleanestWindow.label}.`
        : '';
      const scaleName = useUsScale ? 'US EPA AQI' : 'Universal AQI';
      const briefingText = [
        `ClearHearth daily air quality briefing for ${locationLabel}.`,
        `Current ${scaleName} is ${primaryAqi?.aqi ?? 'unavailable'}, rated ${badgeLabel}.`,
        `Fine particulate PM 2.5 is ${pm25.toFixed(1)} micrograms per cubic meter, which is ${whoMultiple} times the World Health Organization 24-hour guideline.`,
        `Winter thermal inversion risk is ${inversionRisk.severity}. ${inversionRisk.summary}`,
        cleanWindowText,
        `Guidance for ${profile.householdName}: ${severity.maskAdvice}`,
      ]
        .filter(Boolean)
        .join(' ');

      let audioBase64: string | undefined;
      let fallbackText = briefingText;

      try {
        const payload = await safeFetchJson<{
          audioBase64?: string;
          fallbackSpeech?: boolean;
          text?: string;
        }>('/api/advisor/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: briefingText }),
        });
        audioBase64 = payload.audioBase64;
        if (payload.text) fallbackText = payload.text;
      } catch {
        audioBase64 = undefined;
      }

      if (audioBase64) {
        setAudioUrl(`data:audio/wav;base64,${audioBase64}`);
        return;
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(fallbackText);
        utterance.rate = 0.98;
        utterance.onend = () => setIsSpeakingLocal(false);
        utterance.onerror = () => setIsSpeakingLocal(false);
        setIsSpeakingLocal(true);
        window.speechSynthesis.speak(utterance);
        return;
      }

      throw new Error('Audio briefing is unavailable on this browser.');
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Audio briefing failed.');
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  return (
    <section
      id="conditions"
      aria-label="Live air quality and winter inversion telemetry"
      className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <SectionCard className="flex flex-col justify-between lg:col-span-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">
                  {airQuality.dataSource ?? 'Live Environmental Telemetry'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Updated{' '}
                  {new Date(airQuality.dateTime).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {localAqi && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {localAqi.displayName}: {localAqi.aqiDisplay}
                    </span>
                  </>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-4">
                <div>
                  <span className="font-mono text-5xl font-semibold tracking-tight text-slate-900 tabular-nums">
                    {primaryAqi?.aqiDisplay ?? '--'}
                  </span>
                  <span className="ml-2 text-xs font-medium text-slate-500">
                    {primaryAqi?.displayName ?? 'AQI'}
                  </span>
                </div>
                <div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${badgeStyle.surfaceClass} ${badgeStyle.borderClass} ${badgeStyle.textClass}`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{badgeLabel}</span>
                  </span>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Dominant pollutant:{' '}
                    <strong className="font-semibold text-slate-900">
                      {(primaryAqi?.dominantPollutant ?? 'pm25').toUpperCase()}
                    </strong>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">
                      PM2.5 is {pm25.toFixed(1)} µg/m³ ({whoMultiple}× WHO 24h limit)
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => void handlePlayAudioBriefing()}
                disabled={isGeneratingAudio}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 min-h-10 cursor-pointer whitespace-nowrap"
              >
                {isGeneratingAudio ? (
                  <Loader2 className="h-4 w-4 animate-spin text-teal-700" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-teal-700" aria-hidden="true" />
                )}
                <span>
                  {isGeneratingAudio
                    ? 'Synthesizing...'
                    : isSpeakingLocal
                      ? 'Stop Briefing'
                      : 'Listen to Briefing'}
                </span>
              </button>
            </div>
          </div>

          {audioUrl && (
            <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/60 p-3">
              <p className="mb-1.5 text-xs font-medium text-teal-950">
                Daily Family Audio Briefing (Gemini Speech)
              </p>
              <audio controls src={audioUrl} className="w-full h-9" />
            </div>
          )}
          {audioError && (
            <p role="alert" className="mt-2 text-xs text-rose-700">
              {audioError}
            </p>
          )}

          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-medium text-slate-900">
              Immediate Respiratory Guidance for {profile.householdName}
            </p>
            <p className="mt-1 text-sm text-slate-700 leading-relaxed">
              {severity.maskAdvice}{' '}
              {airQuality.healthRecommendations.children ||
                airQuality.healthRecommendations.generalPopulation ||
                ''}
            </p>
          </div>

          <AqiForecastChart forecastWindows={forecastWindows} />
        </SectionCard>

        <InversionDiagnosticCard
          inversionRisk={inversionRisk}
          weather={weather}
          pollutants={airQuality.pollutants}
        />
      </div>
    </section>
  );
}
