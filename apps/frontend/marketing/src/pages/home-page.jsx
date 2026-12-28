import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown01Icon } from 'hugeicons-react';
import { cn } from '@smo/ui/lib/utils';
import { Action } from '../components/action';
import { usePlans } from '../components/plans';
import { PricingStage } from '../components/pricing-stage';
import { links, paymentWays, walkStops } from '../data/site';
import { usePageMeta } from '../lib/use-page-meta';
import { Apps } from '../sections/apps';
import { Faq } from '../sections/faq';
import { Features } from '../sections/features';
import { Hero } from '../sections/hero';
import { ProductTour } from '../sections/product-tour';
import { Start } from '../sections/start';
import { Backdrop } from '../restaurant/backdrop';

/** One stop of the walk. The gap below it is where the camera travels to the next one. */
function Stop({ n, side = 'left', last = false, className, children, ...props }) {
  return (
    <section data-stop={n} className={cn('container mx-auto flex min-h-svh px-4 md:px-8', !last && 'mb-[45svh] md:mb-[60vh]', 'items-start pt-28 landscape:items-center landscape:pt-20', side === 'right' && 'landscape:justify-end', className)} {...props}>
      {children}
    </section>
  );
}

function Scene({ title, body, points, children }) {
  return (
    <div className="walk-words max-w-lg">
      <h2 className="font-elsie text-[2.1rem] leading-[1.08] text-balance md:text-5xl">{title}</h2>
      <p className="mt-4 text-pretty text-base text-foreground/80 md:text-lg">{body}</p>
      {points && <ul className="mt-5 space-y-2 text-[15px] md:text-base">{points.map((p) => <li key={p} className="flex gap-3"><span aria-hidden="true" className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />{p}</li>)}</ul>}
      {children}
    </div>
  );
}

const Panel = ({ className, ...props }) => <div className={cn('walk-panel p-5 sm:p-8 lg:p-10', className)} {...props} />;

export default function HomePage() {
  usePageMeta();
  const page = useRef(null);
  const plans = usePlans();

  return (
    <div ref={page} className="relative isolate -mt-[72px] lg:-mt-[88px]">
      <Backdrop page={page} />

      <Stop n={0} className="relative">
        <Hero />
        <p aria-hidden="true" className="absolute inset-x-0 bottom-6 hidden items-center justify-center gap-2 text-sm text-foreground/70 landscape:flex">Scroll to walk in <ArrowDown01Icon size={16} className="motion-safe:animate-bounce" /></p>
      </Stop>

      {walkStops.map((s, i) => <Stop key={s.title} n={i + 1} side={s.side}><Scene {...s} /></Stop>)}

      <Stop n={4}>
        <Scene title="Guests pay you directly." body="Order money never passes through Scan My Order, and we take no share of it. GST is worked out on every bill.">
          <dl className="mt-6 divide-y divide-foreground/15 border-y border-foreground/15">
            {paymentWays.map((way) => <div key={way.title} className="py-3"><dt className="font-semibold">{way.title}</dt><dd className="mt-0.5 text-pretty text-[15px] text-foreground/75">{way.body}</dd></div>)}
          </dl>
          <p className="mt-4 hidden text-pretty text-[15px] text-foreground/75 landscape:block">No internet? The <Link to="/windows" className="font-medium text-foreground underline underline-offset-4">Windows app</Link> keeps billing.</p>
        </Scene>
      </Stop>

      <div data-stop={5} className="container mx-auto mb-[45svh] space-y-6 px-3 pb-10 pt-28 md:mb-[60vh] md:px-8">
        <Panel><ProductTour /></Panel>
        <Panel><Features /></Panel>
        <Panel><Apps /></Panel>
      </div>

      <div data-stop={6} className="container mx-auto mb-[45svh] space-y-6 px-3 pb-10 pt-28 md:mb-[60vh] md:px-8">
        <section id="pricing" className="scroll-mt-24">
          <PricingStage plans={plans} title="One fixed price" body="Add as many staff, tables and dishes as you like." className="rounded-[28px] border border-foreground/10 py-10 md:py-14">
            <Link to="/pricing#compare" className="mt-3 inline-flex min-h-[44px] items-center font-medium underline underline-offset-4">Compare the plans</Link>
          </PricingStage>
        </section>
        <Panel><Start /></Panel>
        <Panel><Faq /></Panel>
      </div>

      <Stop n={7} last className="landscape:!items-start landscape:justify-center landscape:!pt-[15vh] landscape:text-center">
        <div className="walk-words max-w-2xl">
          <h2 className="font-elsie text-[2.3rem] leading-[1.08] text-balance md:text-6xl">Try it in your restaurant for 14 days.</h2>
          <p className="mt-4 text-pretty text-lg text-foreground/80">Leave your number and we will help you set it up.</p>
          <div className="mt-7 flex flex-wrap gap-3 landscape:justify-center">
            <Action to="/contact">Start free trial</Action>
            {links.whatsapp && <Action href={`https://wa.me/${links.whatsapp}`} look="quiet" target="_blank" rel="noreferrer">Ask on WhatsApp</Action>}
          </div>
        </div>
      </Stop>
    </div>
  );
}
