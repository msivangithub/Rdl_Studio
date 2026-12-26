// When a saved view is opened from the sidebar, scroll to its section once the page is ready.
import { useEffect } from 'react';

export function usePivotOpen(view, ready) {
  useEffect(() => {
    if (!view || !ready) return undefined;
    const t = setTimeout(() => document.getElementById('pivot')?.scrollIntoView({ block: 'start' }), 300);
    return () => clearTimeout(t);
  }, [view, ready]);
}
