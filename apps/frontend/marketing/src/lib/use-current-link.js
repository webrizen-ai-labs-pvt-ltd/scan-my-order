import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

// Homepage sections and the navigation link each belongs to
const SECTIONS = { product: '/#product', features: '/#features', apps: '/#apps', pricing: '/pricing', faq: '/#faq' };

/** The navigation link for where the visitor is: the open page, or on the homepage the section in the middle of the screen */
export function useCurrentLink() {
  const { pathname } = useLocation();
  const [section, setSection] = useState(null);

  useEffect(() => {
    if (pathname !== '/') return undefined;
    const watcher = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) setSection(target.id);
        else setSection((now) => (now === target.id ? null : now));
      }
    }, { rootMargin: '-40% 0px -60% 0px' });
    Object.keys(SECTIONS).forEach((id) => {
      const el = document.getElementById(id);
      if (el) watcher.observe(el);
    });
    return () => { watcher.disconnect(); setSection(null); };
  }, [pathname]);

  return pathname === '/' ? SECTIONS[section] || null : pathname;
}
