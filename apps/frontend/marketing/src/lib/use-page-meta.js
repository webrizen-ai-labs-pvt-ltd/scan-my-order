import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SITE_URL, pageMeta } from '../data/page-meta';

const set = (selector, value) => document.querySelector(selector)?.setAttribute('content', value);

/** Sets the page's title, description, canonical link and preview tags. Pages not in pageMeta stay out of Google. */
export function usePageMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    const path = pathname.replace(/(.)\/+$/, '$1');
    const meta = pageMeta[path];
    const { title, description } = meta || { title: 'Page not found | Scan My Order', description: pageMeta['/'].description };
    document.title = title;
    set('meta[name="description"]', description);
    set('meta[property="og:title"]', title);
    set('meta[property="og:description"]', description);
    set('meta[property="og:url"]', SITE_URL + path);
    set('meta[name="robots"]', meta ? 'index, follow, max-image-preview:large' : 'noindex');
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', SITE_URL + (meta ? path : '/'));
  }, [pathname]);
}
