import { readFileSync } from 'node:fs';
import { SITE_URL, pageMeta } from './src/data/page-meta.js';
import { faqs, legal, links, pricingFaqs } from './src/data/site.js';
import { plansCopy } from './src/data/plans.js';
import { topicAt } from './src/data/topics.js';

const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const json = (data) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`;

const questions = (items) => json({ '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
const company = { '@type': 'Organization', '@id': `${SITE_URL}/#company` };

/** What a page is about, in the form search engines read. Only facts that the page itself shows. */
function factsFor(path) {
  const { title, description } = pageMeta[path];
  const app = (more) => json({ '@type': 'SoftwareApplication', applicationCategory: 'BusinessApplication', url: SITE_URL + path, description, publisher: company, ...more });
  const plans = plansCopy.map((p) => ({
    '@type': 'Offer', name: p.name, description: p.description, price: p.price, priceCurrency: p.currency, url: `${SITE_URL}/pricing`,
    priceSpecification: { '@type': 'UnitPriceSpecification', price: p.price, priceCurrency: p.currency, unitText: 'month', billingDuration: 'P1M' },
  }));
  if (path === '/') {
    return [
      json({ '@type': 'WebSite', name: 'Scan My Order', alternateName: ['ScanMyOrder', 'scanmyorder.com'], url: `${SITE_URL}/` }),
      json({
        ...company, name: 'Scan My Order', legalName: legal.company, url: `${SITE_URL}/`, logo: `${SITE_URL}/logo.png`, email: links.contactEmail,
        contactPoint: { '@type': 'ContactPoint', contactType: 'sales', telephone: `+${links.whatsapp}`, email: links.contactEmail, areaServed: 'IN' },
      }),
      app({ name: 'Scan My Order', operatingSystem: 'Web, Windows, Android', offers: plans }),
      questions(faqs),
    ];
  }
  const topic = topicAt(path);
  const crumbs = json({
    '@type': 'BreadcrumbList',
    itemListElement: [['Home', '/'], [topic?.name || title.split(' | ')[0], path]].map(([name, to], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + to })),
  });
  if (topic) return [crumbs, questions(topic.questions)];
  if (path === '/pricing') return [crumbs, app({ name: 'Scan My Order', url: `${SITE_URL}/`, operatingSystem: 'Web, Windows, Android', offers: plans }), questions(pricingFaqs)];
  if (path === '/windows') return [crumbs, app({ name: 'Scan My Order OS', operatingSystem: 'Windows 10, Windows 11' })];
  if (path === '/android') return [crumbs, app({ name: 'Scan My Order Lite', operatingSystem: 'Android' })];
  return [crumbs];
}

function headFor(path) {
  const meta = pageMeta[path];
  const { title, description } = meta || { title: 'Page not found | Scan My Order', description: pageMeta['/'].description };
  const url = SITE_URL + path;
  const tags = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<meta name="robots" content="${meta ? 'index, follow, max-image-preview:large' : 'noindex'}" />`,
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
  if (meta) tags.push(...factsFor(path));
  return tags.join('\n  ');
}

/**
 * The build writes an HTML file per page with that page's own title, description, preview tags and
 * facts for search engines. (prerender.mjs then puts the page's words in.) It also adds robots.txt,
 * sitemap.xml, the preview picture and a 404 page. These stay out of packages/shared/public,
 * which every app shares.
 */
export function seo() {
  let building = false;
  return {
    name: 'smo-seo',
    apply: (_config, { isSsrBuild }) => !isSsrBuild, // not for the build that prerender.mjs uses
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
        add('icon-192.png', readFileSync(new URL('./src/assets/icon-192.png', import.meta.url)));
        add('share.jpg', readFileSync(new URL('./src/assets/share.jpg', import.meta.url)));
        add('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
        add('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(pageMeta).map((path) => `  <url><loc>${SITE_URL}${path}</loc></url>`).join('\n')}\n</urlset>\n`);
      },
    },
  };
}
