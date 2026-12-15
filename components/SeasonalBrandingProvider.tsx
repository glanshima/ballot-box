'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const SeasonalBrandingContext = createContext(false);

export function SeasonalBrandingProvider({ initialChristmas, refreshInMs, children }: { initialChristmas: boolean; refreshInMs: number; children: ReactNode }) {
  const [christmas, setChristmas] = useState(initialChristmas);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const schedule = (delay: number) => {
      timer = setTimeout(async () => {
        try {
          const response = await fetch('/api/seasonal-branding', { cache: 'no-store' });
          if (response.ok) {
            const result = await response.json() as { christmas: boolean; refreshInMs: number };
            if (!cancelled) setChristmas(result.christmas);
            if (!cancelled) schedule(result.refreshInMs);
          } else if (!cancelled) schedule(60_000);
        } catch {
          if (!cancelled) schedule(60_000);
        }
      }, delay);
    };
    schedule(refreshInMs);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [refreshInMs]);

  return <SeasonalBrandingContext.Provider value={christmas}>{children}</SeasonalBrandingContext.Provider>;
}

export function useChristmasBranding() {
  return useContext(SeasonalBrandingContext);
}
