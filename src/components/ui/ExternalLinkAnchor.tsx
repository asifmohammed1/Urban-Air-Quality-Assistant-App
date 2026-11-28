import { ExternalLink } from 'lucide-react';
import { sanitizeExternalUrl } from '../../shared/airQualityModel.ts';

interface ExternalLinkAnchorProps {
  href: string | null | undefined;
  label: string;
  className?: string;
}

export function ExternalLinkAnchor({
  href,
  label,
  className = 'inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:underline',
}: ExternalLinkAnchorProps) {
  const safeHref = sanitizeExternalUrl(href);
  if (!safeHref) return null;

  return (
    <a href={safeHref} target="_blank" rel="noopener noreferrer" className={className}>
      <span>{label}</span>
      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}
