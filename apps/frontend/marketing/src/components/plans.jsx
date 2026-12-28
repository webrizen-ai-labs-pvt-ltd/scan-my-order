import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Tick02Icon } from 'hugeicons-react';
import { PLAN_FEATURES } from '@smo/shared/plans';
import { cn } from '@smo/ui/lib/utils';
import { plansCopy } from '../data/plans';
import { getPlans } from '../lib/api';
import { Action } from './action';

const PERIOD = { MONTHLY: 'month', YEARLY: 'year' };
const MOST_LINES = 7; // a longer list ends with a link to the full comparison
const BASE = ['QR menu, counter billing and kitchen screen', 'GST bills and sales report', 'Cash and your own UPI'];

const tidy = (plans) => plans.map((plan) => ({ ...plan, name: plan.name.replace(/\s+plan$/i, '') }));

/** The plans on sale: our copy at first, then what the admin panel has now. Empty when nothing is on sale. */
export function usePlans() {
  const [plans, setPlans] = useState(() => tidy(plansCopy));
  useEffect(() => {
    let here = true;
    getPlans().then((now) => here && setPlans(tidy(now)), () => {});
    return () => { here = false; };
  }, []);
  return plans;
}

const price = (plan) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: plan.currency || 'INR', maximumFractionDigits: 0 }).format(plan.price);
export const storesText = (n) => (n === 1 ? '1 store' : n >= 100 ? 'Unlimited stores' : `Up to ${n} stores`);
const labels = (keys) => PLAN_FEATURES.filter((f) => keys.includes(f.key)).map((f) => f.label);

/** When a plan has everything the one before it has, only the extras are worth listing */
function planLines(plan, before) {
  const grows = before?.features.length > 0 && before.features.every((key) => plan.features.includes(key));
  const extras = labels(grows ? plan.features.filter((key) => !before.features.includes(key)) : plan.features);
  return grows ? [`Everything in ${before.name}`, ...extras] : [...BASE, ...extras];
}

export function PlanCards({ plans }) {
  if (!plans.length) {
    return (
      <div className="border-y border-border py-8 md:flex md:items-center md:justify-between md:gap-10">
        <p className="max-w-xl text-pretty text-lg">Leave your number and we’ll send you our prices.</p>
        <Action to="/contact" className="mt-5 md:mt-0">Ask for prices</Action>
      </div>
    );
  }

  return (
    <>
      <ul className={cn('relative grid gap-4 lg:gap-5', plans.length === 2 ? 'md:grid-cols-2' : plans.length > 2 && 'lg:grid-cols-3')}>
        {plans.map((plan, i) => {
          const lines = planLines(plan, plans[i - 1]), shown = lines.length > MOST_LINES ? lines.slice(0, MOST_LINES - 1) : lines;
          const bright = plans.length === 3 && i === 1;
          return (
            <li key={plan.id} className={cn('plan-card', bright && 'plan-card-bright')}>
              <h3 className="text-xl font-medium">{plan.name}</h3>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="plan-price tabular-nums">{plan.price > 0 ? price(plan) : 'Free'}</span>
                {plan.price > 0 && <span className="text-lg text-foreground/70">a {PERIOD[plan.interval] || 'month'}</span>}
              </p>
              {plan.description && <p className="mt-4 text-pretty text-[15px] text-foreground/75">{plan.description}</p>}
              <ul className="mb-8 mt-6 space-y-3 text-[15px]">
                {[storesText(plan.maxStores), ...shown].map((text) => (
                  <li key={text} className="flex items-center gap-3">
                    <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foreground/15"><Tick02Icon size={14} strokeWidth={2.5} /></span>
                    {text}
                  </li>
                ))}
                {shown.length < lines.length && (
                  <li><Link to="/pricing#compare" className="inline-flex min-h-[32px] items-center pl-9 underline underline-offset-4 hover:text-primary">{lines.length - shown.length} more features</Link></li>
                )}
              </ul>
              <Action to="/contact" look={bright ? 'main' : 'quiet'} className="mt-auto w-full">Start free trial</Action>
            </li>
          );
        })}
      </ul>
      <p className="relative mt-6 text-[15px] text-foreground/75">The 14-day trial has every feature on, whichever plan you choose later.</p>
    </>
  );
}
