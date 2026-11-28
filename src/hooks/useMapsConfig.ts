import { useCallback, useEffect, useState } from 'react';
import { safeFetchJson } from '../lib/http.ts';

/** Resolves the client Google Maps API key and tracks Maps auth or quota events cleanly. */
export function useMapsConfig() {
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || ''
  );
  const [mapsAuthFailed, setMapsAuthFailed] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    const onAuthFailure = () => setMapsAuthFailed(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    window.addEventListener('gmp-auth-failure', onAuthFailure);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('gmp-auth-failure', onAuthFailure);
    };
  }, []);

  useEffect(() => {
    if (mapsApiKey) return;
    let active = true;
    safeFetchJson<{ apiKey?: string }>('/api/config/maps')
      .then((data) => {
        if (active && data.apiKey) setMapsApiKey(data.apiKey);
      })
      .catch(() => {
        if (active) setMapsAuthFailed(true);
      });
    return () => {
      active = false;
    };
  }, [mapsApiKey]);

  const handleMapsAuthFailure = useCallback(() => setMapsAuthFailed(true), []);

  return {
    mapsApiKey,
    mapsEnabled: Boolean(mapsApiKey) && !mapsAuthFailed,
    quotaExceeded,
    handleMapsAuthFailure,
  };
}
