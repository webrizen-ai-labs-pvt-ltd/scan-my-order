import { Link } from 'react-router-dom';
import { Mail01Icon } from 'hugeicons-react';
import people from '../assets/people.webp';
import { footerColumns, legal, links } from '../data/site';
import { Action } from './action';
import { Brand } from './brand';

const linkClass = 'inline-flex min-h-[44px] items-center text-[15px] text-foreground/75 underline-offset-4 transition-colors hover:text-primary hover:underline';

/** The end of every page: an evening scene, so it is dark in both themes */
export function Footer() {
  return (
    <footer className="site-footer dark relative overflow-hidden text-foreground">
      <div className="container mx-auto grid gap-x-10 gap-y-12 px-4 pt-14 md:px-8 md:pt-20 lg:grid-cols-[1.35fr_2fr]">
        <div>
          <Brand />
          <p className="mt-6 max-w-sm text-balance font-elsie text-[1.75rem] leading-[1.15] md:text-[2.1rem]">Questions about your restaurant? Ask us.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Action href={`mailto:${links.contactEmail}`} look="quiet" small><Mail01Icon size={17} aria-hidden="true" />{links.contactEmail}</Action>
            {links.whatsapp && <Action href={`https://wa.me/${links.whatsapp}`} look="quiet" small target="_blank" rel="noreferrer">WhatsApp</Action>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
          {footerColumns.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <h2 className="text-[15px] font-semibold">{column.heading}</h2>
              <ul className="mt-2">
                {column.items.map((item) => (
                  <li key={item.label}>
                    {item.to ? <Link to={item.to} className={linkClass}>{item.label}</Link> : <a href={item.href} className={linkClass}>{item.label}</a>}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      {/* Everyone from the 3D restaurant, standing on the name. (The picture is made in studio/figures.js.) */}
      <div aria-hidden="true" className="site-footer-stage">
        <div className="site-footer-people"><img src={people} alt="" width={2600} height={490} loading="lazy" decoding="async" /></div>
        <svg viewBox="0 0 1000 184" className="site-footer-name">
          <defs><linearGradient id="footer-name" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffd873" /><stop offset="0.5" stopColor="#f2a01c" /><stop offset="1" stopColor="#8a3a10" /></linearGradient></defs>
          <text x="500" y="137" textAnchor="middle" textLength="990" lengthAdjust="spacingAndGlyphs" fontSize="168" fill="url(#footer-name)">Scan My Order</text>
        </svg>
      </div>

      <div className="relative border-t border-foreground/10">
        <div className="container mx-auto flex flex-col gap-1 px-4 py-6 text-sm text-foreground/65 sm:flex-row sm:justify-between md:px-8">
          <p>© {new Date().getFullYear()} {legal.company}</p>
          <p>Billing, QR ordering, kitchen and stock for restaurants</p>
        </div>
      </div>
    </footer>
  );
}
