import { readFileSync } from 'node:fs';
import { SITE_URL, pageMeta } from './src/data/page-meta.js';
import { faqs, legal } from './src/data/site.js';

const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const json = (data) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`;

function headFor(path) {
  const meta = pageMeta[path];
  const { title, description } = meta || { title: 'Page not found | Scan My Order', description: pageMeta['/'].description };
  const url = SITE_URL + path;
  const tags = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<meta name="robots" content="${meta ? 'index, follow' : 'noindex'}" />`,
    `<link rel="canonical" href="${meta ? url : `${SITE_URL}/`}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Scan My Order" />',
    '<meta property="og:locale" content="en_IN" />',
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE_URL}/share.jpg" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="Scan My Order billing screen and the menu on a guest’s phone" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ];
  if (path === '/') {
    tags.push(
      json({ '@type': 'Organization', name: 'Scan My Order', legalName: legal.company, url: SITE_URL, logo: `${SITE_URL}/logo.png` }),
      json({ '@type': 'SoftwareApplication', name: 'Scan My Order', applicationCategory: 'BusinessApplication', operatingSystem: 'Web, Windows, Android', url: SITE_URL, description }),
      json({ '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) })
    );
  }
  return tags.join('\n  ');
}

/**
 * Google and link previews read a page before its scripts run, so the build writes an HTML file
 * per page with that page's own title, description and preview tags. It also adds robots.txt,
 * sitemap.xml, the preview picture and a 404 page. These stay out of packages/shared/public,
 * which every app shares.
 */
export function seo() {
  let building = false;
  return {
    name: 'smo-seo',
    configResolved(config) { building = config.command === 'build'; },
    transformIndexHtml: {
      order: 'pre',
      // The build keeps the marker until every page's file is written below
      handler: (html) => (building ? html : html.replace('<!--seo-->', () => headFor('/'))),
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const add = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
        const index = bundle['index.html'];
        const shell = String(index?.source);
        if (!shell.includes('<!--seo-->')) this.error('index.html lost its <!--seo--> marker');
        for (const path of Object.keys(pageMeta)) {
          const html = shell.replace('<!--seo-->', () => headFor(path));
          if (path === '/') index.source = html;
          else add(`${path.slice(1)}.html`, html);
        }
        add('404.html', shell.replace('<!--seo-->', () => headFor('/404')));
        add('share.jpg', readFileSync(new URL('./src/assets/share.jpg', import.meta.url)));
        add('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
        add('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(pageMeta).map((path) => `  <url><loc>${SITE_URL}${path}</loc></url>`).join('\n')}\n</urlset>\n`);
      },
    },
  };
}
