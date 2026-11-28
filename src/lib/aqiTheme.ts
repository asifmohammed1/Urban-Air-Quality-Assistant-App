import type { AqiSeverityLevel } from '../shared/types.ts';

export interface AqiBadgeStyle {
  textClass: string;
  surfaceClass: string;
  borderClass: string;
}

const SEVERITY_STYLES: Record<AqiSeverityLevel, AqiBadgeStyle> = {
  Excellent: {
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
  Moderate: {
    textClass: 'text-amber-900',
    surfaceClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  'Sensitive Risk': {
    textClass: 'text-orange-900',
    surfaceClass: 'bg-orange-50',
    borderClass: 'border-orange-200',
  },
  Unhealthy: {
    textClass: 'text-rose-900',
    surfaceClass: 'bg-rose-50',
    borderClass: 'border-rose-200',
  },
  Severe: {
    textClass: 'text-red-950',
    surfaceClass: 'bg-red-100',
    borderClass: 'border-red-300',
  },
};

export function getAqiBadgeStyle(level: AqiSeverityLevel): AqiBadgeStyle {
  return SEVERITY_STYLES[level];
}
