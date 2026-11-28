import type { ReactNode } from 'react';

interface SectionCardProps {
  children: ReactNode;
  className?: string;
}

export function SectionCard({ children, className = '' }: SectionCardProps) {
  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-6 ${className}`.trim()}>
      {children}
    </div>
  );
}
