// When the filters (dates, site, ...) change after the first load, show the one-screen summary (headline figures).
import { useEffect, useRef } from 'react';
import { showSummary } from './progress.js';

export function useSummaryOnChange(key) {
  const prev = useRef('');
  useEffect(() => {
    const was = prev.current;
    prev.current = key;
    if (was && key && was !== key) { const t = setTimeout(showSummary, 60); return () => clearTimeout(t); }
    return undefined;
  }, [key]);
}
