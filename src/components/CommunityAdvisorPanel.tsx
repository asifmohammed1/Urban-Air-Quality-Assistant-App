import { useState, type FormEvent } from 'react';
import { Globe, MapPin, Send } from 'lucide-react';
import { safeFetchJson } from '../lib/http.ts';
import type {
  AqiScale,
  GeoCoordinates,
  GroundedSourceLink,
  HouseholdProfile,
} from '../shared/airQualityModel.ts';
import { buildAdaptiveAdvisorAnswer } from '../shared/fallbackAdvisor.ts';
import { AccessibleTabs, type TabOption } from './ui/AccessibleTabs.tsx';
import { ExternalLinkAnchor } from './ui/ExternalLinkAnchor.tsx';
import { SafeMarkdown } from './ui/SafeMarkdown.tsx';
import { SectionCard } from './ui/SectionCard.tsx';

interface CommunityAdvisorPanelProps {
  locationLabel: string;
  coords: GeoCoordinates;
  currentAqi: number;
  aqiScale: AqiScale;
  pm25UgM3: number;
  profile: HouseholdProfile;
}

type AdvisorMode = 'search_policy' | 'maps_sanctuaries';

const ADVISOR_TABS: ReadonlyArray<TabOption<AdvisorMode>> = [
  {
    id: 'search_policy',
    label: 'Web & Policy Search',
    icon: <Globe className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    id: 'maps_sanctuaries',
    label: 'Maps Sanctuaries',
    icon: <MapPin className="h-3.5 w-3.5" aria-hidden="true" />,
  },
];

const SUGGESTED_QUESTIONS: ReadonlyArray<{ label: string; mode: AdvisorMode }> = [
  {
    label: 'Are there winter smog or wood-burning advisories active here today?',
    mode: 'search_policy',
  },
  {
    label: 'How should we build a safe DIY box-fan MERV-13 filter for our kids’ bedroom?',
    mode: 'search_policy',
  },
  {
    label: 'Which nearby indoor libraries or transit hubs are best during peak smog?',
    mode: 'maps_sanctuaries',
  },
];

export function CommunityAdvisorPanel({
  locationLabel,
  coords,
  currentAqi,
  aqiScale,
  pm25UgM3,
  profile,
}: CommunityAdvisorPanelProps) {
  const [mode, setMode] = useState<AdvisorMode>('search_policy');
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [answerMarkdown, setAnswerMarkdown] = useState<string | null>(null);
  const [sources, setSources] = useState<GroundedSourceLink[]>([]);

  const submitQuery = async (targetQuestion: string, targetMode: AdvisorMode) => {
    setIsLoading(true);
    const householdSummary = `${profile.householdSize} people (${profile.sensitiveGroups.join(', ') || 'general family'}), ${profile.commuteMode}, ${profile.heatingSource}`;
    const requestInput = {
      question: targetQuestion,
      locationName: locationLabel,
      coordinates: coords,
      mode: targetMode,
      currentAqi,
      aqiScale,
      pm25UgM3,
      householdSummary,
    };

    try {
      const payload = await safeFetchJson<{ markdown: string; sources?: GroundedSourceLink[] }>(
        '/api/advisor/ask',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestInput),
        }
      );
      setAnswerMarkdown(payload.markdown);
      setSources(payload.sources ?? []);
    } catch {
      const fallback = buildAdaptiveAdvisorAnswer(requestInput);
      setAnswerMarkdown(fallback.markdown);
      setSources(fallback.sources);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 2) return;
    void submitQuery(trimmed, mode);
  };

  return (
    <section
      id="community-advisor"
      aria-label="Community and household air quality advisor"
      aria-busy={isLoading}
      className="mx-auto max-w-7xl px-4 py-6 pb-12 sm:px-6 lg:px-8"
    >
      <SectionCard>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Grounded Community & Policy Advisor
            </h2>
            <p className="text-sm text-slate-600">
              Ask about local winter smog alerts, school recess thresholds, indoor filtration math,
              or nearby clean-air places.
            </p>
          </div>

          <AccessibleTabs
            ariaLabel="Advisor search mode"
            idPrefix="advisor"
            tabs={ADVISOR_TABS}
            activeId={mode}
            onChange={setMode}
          />
        </div>

        <div id={`advisor-panel-${mode}`} role="tabpanel" aria-labelledby={`advisor-tab-${mode}`}>
          <div className="mt-4 flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setMode(item.mode);
                  setQuestion(item.label);
                  void submitQuery(item.label, item.mode);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer text-left"
              >
                {item.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <label htmlFor="advisor-question-input" className="sr-only">
              Ask the air quality advisor a question
            </label>
            <input
              id="advisor-question-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={600}
              placeholder={
                mode === 'maps_sanctuaries'
                  ? 'Ask for indoor clean-air libraries, museums, or transit near you...'
                  : 'Ask about local smog advisories, school air rules, or mask grades...'
              }
              className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-teal-700 focus:outline-none min-h-11"
            />
            <button
              type="submit"
              disabled={isLoading || question.trim().length < 2}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 min-h-11 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{isLoading ? 'Searching...' : 'Ask Advisor'}</span>
            </button>
          </form>

          {answerMarkdown && (
            <div
              className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-5"
              aria-live="polite"
            >
              <SafeMarkdown content={answerMarkdown} />

              {sources.length > 0 && (
                <div className="mt-4 border-t border-slate-200 pt-3">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Verified Grounding Sources
                  </h3>
                  <ul className="mt-2 flex flex-wrap gap-3">
                    {sources.map((src) => (
                      <li key={`${src.kind}-${src.uri}`}>
                        <ExternalLinkAnchor href={src.uri} label={src.title} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </SectionCard>
    </section>
  );
}
