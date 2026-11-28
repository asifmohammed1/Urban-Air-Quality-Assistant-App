import { SlidersHorizontal } from 'lucide-react';

interface HeaderBarProps {
  onOpenProfile: () => void;
}

const NAV_LINKS = [
  { href: '#conditions', label: 'Conditions' },
  { href: '#action-plan', label: 'Action Plan' },
  { href: '#neighborhood-map', label: 'Neighborhood Map' },
  { href: '#community-advisor', label: 'Advisor' },
] as const;

export function HeaderBar({ onOpenProfile }: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-3.5 sm:px-6 lg:px-8">
        <a
          href="#conditions"
          className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          ClearHearth
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-1"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenProfile}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 min-h-10 cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Household Profile</span>
          </button>
        </div>
      </div>

      <nav
        aria-label="Mobile section navigation"
        className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-100 px-4 py-2 text-xs font-medium text-slate-600"
      >
        {NAV_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            className="hover:text-slate-900 whitespace-nowrap shrink-0 py-1"
          >
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
