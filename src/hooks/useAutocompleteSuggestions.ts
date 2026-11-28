import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface UseAutocompleteSuggestionsReturn {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  resetSession: () => void;
}

interface ScopedSuggestions {
  query: string;
  items: google.maps.places.AutocompleteSuggestion[];
}

export function useAutocompleteSuggestions(inputString: string): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [result, setResult] = useState<ScopedSuggestions>({ query: '', items: [] });
  const [loadingQuery, setLoadingQuery] = useState<string | null>(null);

  const trimmed = inputString.trim();
  const canQuery = Boolean(placesLib) && trimmed.length >= 2;

  useEffect(() => {
    if (!placesLib || trimmed.length < 2) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setLoadingQuery(trimmed);
      try {
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        if (!cancelled) {
          setResult({ query: trimmed, items: res.suggestions ?? [] });
        }
      } catch (err) {
        if (!cancelled) {
          setResult({ query: trimmed, items: [] });
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      } finally {
        if (!cancelled) setLoadingQuery(null);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, trimmed]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setResult({ query: '', items: [] });
  }, []);

  return {
    suggestions: canQuery && result.query === trimmed ? result.items : [],
    isLoading: canQuery && loadingQuery === trimmed,
    resetSession,
  };
}
