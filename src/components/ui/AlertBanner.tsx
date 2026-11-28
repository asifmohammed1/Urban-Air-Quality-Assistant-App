interface AlertBannerProps {
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/** Accessible inline error alert banner with optional recovery action button. */
export function AlertBanner({
  title,
  message,
  actionLabel,
  onAction,
  className = '',
}: AlertBannerProps) {
  return (
    <div
      role="alert"
      className={`rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-950 ${className}`.trim()}
    >
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      <p className={`${title ? 'mt-1' : ''} text-sm text-rose-800`}>{message}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 rounded-lg bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 min-h-10 cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
