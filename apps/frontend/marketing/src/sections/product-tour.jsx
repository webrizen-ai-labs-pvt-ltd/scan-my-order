import { useRef, useState } from 'react';
import { cn } from '@smo/ui/lib/utils';
import floor from '../assets/screens/floor.webp';
import kitchen from '../assets/screens/kitchen.webp';
import menu from '../assets/screens/menu.webp';
import pos from '../assets/screens/pos.webp';
import sales from '../assets/screens/sales.webp';
import specialMenus from '../assets/screens/special-menus.webp';
import { Phone, Screen } from '../components/screen';
import { SectionHeading } from '../components/section-heading';

const VIEWS = [
  {
    key: 'guest', label: 'Guest', phone: menu,
    title: 'Scan the table, order, pay',
    body: 'The menu opens in the browser with your prices, ratings and dish videos. Sold-out dishes disappear. Guests can call a waiter from the same page.',
    alt: 'Menu on a phone with starters, prices, ratings and a cart total',
  },
  {
    key: 'counter', label: 'Counter', screen: pos, focus: 'right',
    title: 'Bill from the keyboard or by touch',
    body: 'Type a short code or tap the dish. Hold a bill, add a discount, print the bill and the kitchen ticket.',
    alt: 'Counter billing with a nine-item bill, tax and payment method',
  },
  {
    key: 'kitchen', label: 'Kitchen', screen: kitchen,
    title: 'Every order, with its waiting time',
    body: 'Cooks tick off dishes as they finish. If something can’t be made, one tap tells the counter so they can tell the guest.',
    alt: 'Kitchen screen with six orders, their tables and minutes waiting',
  },
  {
    key: 'floor', label: 'Tables', screen: floor,
    title: 'See who needs what',
    body: 'Each table shows if it is cooking, ready, waiting for the bill or calling for help, and how much is still unpaid.',
    alt: 'Tables by area with status, unpaid amount and minutes seated',
  },
  {
    key: 'manager', label: 'Manager', screen: specialMenus,
    title: 'New Year prices, set once',
    body: 'Make a special menu for a festival, a season or happy hour. It starts and ends by itself, and your usual prices come back without touching a dish.',
    alt: 'Special menus for New Year, winter, happy hour and Diwali, with their dates and on and off switches',
  },
  {
    key: 'owner', label: 'Owner', screen: sales,
    title: 'Know how the day went',
    body: 'Sales, GST, cash against online, best dishes and quiet hours. Check it from home, or download it to Excel for your accountant.',
    alt: 'Sales report for a day: total, bills, average bill, GST and sales by hour',
  },
];

export function ProductTour() {
  const [active, setActive] = useState(2); // the guest and counter screens are already at the top of the page
  const tabs = useRef([]);

  const onKeyDown = (e) => {
    const to = { ArrowRight: active + 1, ArrowLeft: active - 1, Home: 0, End: VIEWS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + VIEWS.length) % VIEWS.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="product" className="scroll-mt-28">
      <div>
        <SectionHeading title="The screens your team uses" body="This is the real product. Pick a person to see what they see." />

        <div role="tablist" aria-label="Who is looking" onKeyDown={onKeyDown} className="mt-7 flex overflow-x-auto [scrollbar-width:none] border-b border-border">
          {VIEWS.map((v, i) => (
            <button
              key={v.key}
              ref={(el) => { tabs.current[i] = el; }}
              type="button"
              role="tab"
              id={`tab-${v.key}`}
              aria-selected={i === active}
              aria-controls={`panel-${v.key}`}
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              className={cn(
                'min-h-[48px] shrink-0 border-b-2 px-3.5 text-base font-medium transition-colors md:px-6',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                i === active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              {v.label}
            </button>
          ))}
        </div>

        {VIEWS.map((view, i) => (
          <div key={view.key} id={`panel-${view.key}`} role="tabpanel" aria-labelledby={`tab-${view.key}`} hidden={i !== active} className={cn('mt-8 gap-8 lg:grid-cols-[19rem_1fr] lg:gap-14', i === active && 'grid')}>
            <div>
              <h3 className="text-2xl font-semibold tracking-tight text-balance">{view.title}</h3>
              <p className="mt-3 text-pretty text-muted-foreground">{view.body}</p>
            </div>
            {view.phone
              ? <Phone src={view.phone} alt={view.alt} className="mx-auto w-64 lg:w-[17rem]" />
              : <Screen src={view.screen} alt={view.alt} focus={view.focus} className="self-start" />}
          </div>
        ))}
        <p className="mt-6 text-sm text-muted-foreground">Shown with a made-up restaurant.</p>
      </div>
    </section>
  );
}
