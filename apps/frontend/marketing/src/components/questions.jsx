import { Link } from 'react-router-dom';
import { ArrowDown01Icon } from 'hugeicons-react';

/** Questions that open on a tap. The answers are always in the page, so search engines can read them. */
export function Questions({ items }) {
  return (
    <div className="border-t border-border">
      {items.map((f) => (
        <details key={f.q} className="group border-b border-border">
          <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 rounded-md py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <h3 className="text-base font-medium md:text-lg">{f.q}</h3>
            <ArrowDown01Icon size={18} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <p className="max-w-[65ch] pb-5 text-base leading-relaxed text-muted-foreground">
            {f.a}
            {f.link && <> <Link to={f.link.to} className="font-medium text-foreground underline underline-offset-4">{f.link.label}</Link></>}
          </p>
        </details>
      ))}
    </div>
  );
}
