import { useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import type { AdvisorPlan, HouseholdProfile } from '../shared/airQualityModel.ts';
import { IndoorHacksGrid, RoutinesGrid, SustainableSwapsGrid } from './ActionPlanPanels.tsx';
import { ImpactSimulatorCard } from './ImpactSimulatorCard.tsx';
import { AccessibleTabs, type TabOption } from './ui/AccessibleTabs.tsx';
import { AlertBanner } from './ui/AlertBanner.tsx';
import { SectionCard } from './ui/SectionCard.tsx';

interface TailoredActionPlanProps {
  profile: HouseholdProfile;
  pm25UgM3: number;
  plan: AdvisorPlan | null;
  isLoading: boolean;
  error: string | null;
  onRegenerate: () => void;
}

type PlanTab = 'routines' | 'indoor' | 'swaps';

const PLAN_TABS: ReadonlyArray<TabOption<PlanTab>> = [
  { id: 'routines', label: 'Daily Routines' },
  { id: 'indoor', label: 'Indoor Air Hacks' },
  { id: 'swaps', label: 'Sustainable Swaps' },
];

export function TailoredActionPlan({
  profile,
  pm25UgM3,
  plan,
  isLoading,
  error,
  onRegenerate,
}: TailoredActionPlanProps) {
  const [activeTab, setActiveTab] = useState<PlanTab>('routines');

  return (
    <section
      id="action-plan"
      aria-label="Tailored family action plan and direct impact simulator"
      aria-busy={isLoading}
      className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {isLoading
          ? 'Updating personalized family action plan.'
          : plan
            ? `Action plan ready: ${plan.headline}`
            : ''}
      </div>

      <ImpactSimulatorCard profile={profile} pm25UgM3={pm25UgM3} />

      <SectionCard className="mt-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Personalized Family Action Plan</h2>
            {plan && <p className="mt-1 text-sm text-slate-700">{plan.headline}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <AccessibleTabs
              ariaLabel="Action plan categories"
              idPrefix="plan"
              tabs={PLAN_TABS}
              activeId={activeTab}
              onChange={setActiveTab}
            />

            <button
              type="button"
              onClick={onRegenerate}
              disabled={isLoading}
              aria-label="Regenerate AI action plan"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-10 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh Plan</span>
            </button>
          </div>
        </div>

        {isLoading && !plan && (
          <div className="py-8 grid grid-cols-1 gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((slot) => (
              <div key={slot} className="h-32 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        )}

        {error && !plan && <AlertBanner message={error} className="mt-4 p-4" />}

        {plan && (
          <div className="mt-5">
            <p className="mb-5 text-sm text-slate-600 leading-relaxed">{plan.winterSmogSummary}</p>

            {activeTab === 'routines' && <RoutinesGrid routines={plan.dailyRoutines} />}
            {activeTab === 'indoor' && <IndoorHacksGrid hacks={plan.indoorHacks} />}
            {activeTab === 'swaps' && <SustainableSwapsGrid swaps={plan.sustainableSwaps} />}

            <div className="mt-5 flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
              <div className="text-sm text-slate-700">
                <span className="font-semibold text-slate-900">Neighborhood Collective Step: </span>
                {plan.communityAction}
              </div>
            </div>
          </div>
        )}
      </SectionCard>
    </section>
  );
}
