import { useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import type { AdvisorPlan, HouseholdProfile } from '../shared/airQualityModel.ts';
import { ImpactSimulatorCard } from './ImpactSimulatorCard.tsx';
import { AccessibleTabs, type TabOption } from './ui/AccessibleTabs.tsx';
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
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
          </div>
        )}

        {error && !plan && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            {error}
          </div>
        )}

        {plan && (
          <div className="mt-5">
            <p className="mb-5 text-sm text-slate-600 leading-relaxed">{plan.winterSmogSummary}</p>

            {activeTab === 'routines' && (
              <div
                id="plan-panel-routines"
                role="tabpanel"
                aria-labelledby="plan-tab-routines"
                className="grid grid-cols-1 gap-4 md:grid-cols-2"
              >
                {plan.dailyRoutines.map((routine) => (
                  <article
                    key={`${routine.timeWindow}-${routine.title}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-800 tabular-nums">
                        {routine.timeWindow}
                      </span>
                      <span className="capitalize font-medium text-teal-800">
                        {routine.priority} priority
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                      {routine.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">
                      {routine.guidance}
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-slate-200/80 pt-3 text-xs text-slate-600 sm:grid-cols-2">
                      <div>
                        <span className="font-semibold text-slate-800">Exposure: </span>
                        {routine.exposureImpact}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800">Emissions: </span>
                        {routine.emissionImpact}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {activeTab === 'indoor' && (
              <div
                id="plan-panel-indoor"
                role="tabpanel"
                aria-labelledby="plan-tab-indoor"
                className="grid grid-cols-1 gap-4 md:grid-cols-3"
              >
                {plan.indoorHacks.map((hack) => (
                  <article
                    key={hack.title}
                    className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <div>
                      <div className="text-xs text-slate-500">
                        <span>{hack.estimatedCostTier}</span>
                        <span aria-hidden="true"> · </span>
                        <span>Indoor Protection</span>
                      </div>
                      <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                        {hack.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                        {hack.mechanism}
                      </p>
                      <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                        {hack.actionSteps.map((step) => (
                          <li key={step} className="leading-snug">
                            • {step}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="mt-4 border-t border-slate-200 pt-3 text-xs font-medium text-teal-900">
                      Direct impact: {hack.directImpact}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {activeTab === 'swaps' && (
              <div
                id="plan-panel-swaps"
                role="tabpanel"
                aria-labelledby="plan-tab-swaps"
                className="grid grid-cols-1 gap-4 md:grid-cols-3"
              >
                {plan.sustainableSwaps.map((swap) => (
                  <article
                    key={swap.sustainableAlternative}
                    className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <div>
                      <div className="text-xs text-slate-500">Instead of: {swap.currentHabit}</div>
                      <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                        {swap.sustainableAlternative}
                      </h3>
                      <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                        {swap.feasibilityNote}
                      </p>
                    </div>
                    <div className="mt-4 space-y-1 border-t border-slate-200 pt-3 text-xs">
                      <div className="font-medium text-teal-900">
                        Health benefit: {swap.directHealthBenefit}
                      </div>
                      <div className="font-medium text-slate-700">
                        Emissions cut: {swap.emissionReduction}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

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
