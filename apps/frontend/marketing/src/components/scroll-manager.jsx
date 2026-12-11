import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Scrolls to the `#hash` target after a route change (so `/#features`
 * works from any page), otherwise resets to the top on navigation.
 */
export function ScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      return;
    }
    // Wait until the target page has rendered (lazy pages can take a moment), for up to ~1.5 s.
    let id;
    let tries = 0;
    const seek = () => {
      const target = document.querySelector(hash);
      if (target) target.scrollIntoView({ block: 'start' });
      else if (tries++ < 90) id = requestAnimationFrame(seek);
    };
    id = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(id);
  }, [pathname, hash]);

  return null;
}
