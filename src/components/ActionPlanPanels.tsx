import type {
  IndoorHack,
  RoutineRecommendation,
  SustainableSwap,
} from '../shared/airQualityModel.ts';

export function RoutinesGrid({ routines }: { routines: RoutineRecommendation[] }) {
  return (
    <div
      id="plan-panel-routines"
      role="tabpanel"
      aria-labelledby="plan-tab-routines"
      className="grid grid-cols-1 gap-4 md:grid-cols-2"
    >
      {routines.map((routine) => (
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
          <h3 className="mt-1.5 text-base font-semibold text-slate-900">{routine.title}</h3>
          <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">{routine.guidance}</p>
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
  );
}

export function IndoorHacksGrid({ hacks }: { hacks: IndoorHack[] }) {
  return (
    <div
      id="plan-panel-indoor"
      role="tabpanel"
      aria-labelledby="plan-tab-indoor"
      className="grid grid-cols-1 gap-4 md:grid-cols-3"
    >
      {hacks.map((hack) => (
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
            <h3 className="mt-1.5 text-base font-semibold text-slate-900">{hack.title}</h3>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{hack.mechanism}</p>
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
  );
}

export function SustainableSwapsGrid({ swaps }: { swaps: SustainableSwap[] }) {
  return (
    <div
      id="plan-panel-swaps"
      role="tabpanel"
      aria-labelledby="plan-tab-swaps"
      className="grid grid-cols-1 gap-4 md:grid-cols-3"
    >
      {swaps.map((swap) => (
        <article
          key={swap.sustainableAlternative}
          className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4"
        >
          <div>
            <div className="text-xs text-slate-500">Instead of: {swap.currentHabit}</div>
            <h3 className="mt-1.5 text-base font-semibold text-slate-900">
              {swap.sustainableAlternative}
            </h3>
            <p className="mt-2 text-sm text-slate-700 leading-relaxed">{swap.feasibilityNote}</p>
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
  );
}
