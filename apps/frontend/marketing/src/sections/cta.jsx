import { links } from '../data/site';
import { Action } from '../components/action';
import { SectionHeading } from '../components/section-heading';

export function Cta() {
  return (
    <section className="border-t border-border/70 py-16 md:py-24">
      <div className="container mx-auto flex flex-col gap-8 px-4 md:px-8 lg:flex-row lg:items-end lg:justify-between">
        <SectionHeading title="Try it in your restaurant for 14 days." body="Leave your number and we will help you set it up." />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Action to="/contact">Start free trial</Action>
          {links.whatsapp && <Action href={`https://wa.me/${links.whatsapp}`} look="quiet" target="_blank" rel="noreferrer">Ask on WhatsApp</Action>}
        </div>
      </div>
    </section>
  );
}
