import { Fragment } from 'react';
import { PLAN_FEATURES, PLAN_FEATURE_GROUPS } from '@smo/shared/plans';
import { storesText, usePlans } from '../components/plans';
import { PricingStage } from '../components/pricing-stage';
import { SectionHeading } from '../components/section-heading';
import { Questions } from '../components/questions';
import { pricingFaqs } from '../data/site';
import { Cta } from '../sections/cta';
import { usePageMeta } from '../lib/use-page-meta';

const IN_EVERY_PLAN = ['QR menu', 'Counter billing', 'Kitchen screen', 'Tables and areas', 'Cash and own-UPI payments', 'Order history', 'Sales report', 'GST bills'];

function Row({ label, hint, children }) {
  return (
    <tr className="border-b border-border">
      <th scope="row" className="py-3 pr-2 text-left sm:pr-4 font-normal">
        {label}
        {hint && <span className="mt-0.5 hidden max-w-md text-xs sm:block text-muted-foreground">{hint}</span>}
      </th>
      {children}
    </tr>
  );
}

const Has = ({ yes }) => (
  <td className="px-1 py-3 text-center sm:px-3">
    {yes ? <span className="font-medium">Yes</span> : <span className="text-muted-foreground">No</span>}
  </td>
);

function Compare({ plans }) {
  return (
    <section id="compare" className="scroll-mt-16 border-t border-border/70 py-16 md:py-24">
      <div className="container mx-auto px-4 md:px-8">
        <SectionHeading title="Compare the plans" />
        <div className="mt-8 overflow-x-auto" tabIndex={0} role="region" aria-label="Plan comparison">
          <table className="w-full text-[13px] max-sm:table-fixed sm:min-w-[36rem] sm:text-sm md:text-base">
            <thead>
              <tr className="border-b-2 border-foreground/30">
                <td className="max-sm:w-[34%]" />
                {plans.map((p) => <th key={p.id} scope="col" className="px-1 py-3 text-center sm:px-3 font-semibold">{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              <Row label="Stores">{plans.map((p) => <td key={p.id} className="px-1 py-3 text-center sm:px-3">{storesText(p.maxStores)}</td>)}</Row>
              {IN_EVERY_PLAN.map((name) => <Row key={name} label={name}>{plans.map((p) => <Has key={p.id} yes />)}</Row>)}
              {PLAN_FEATURE_GROUPS.map((group) => (
                <Fragment key={group}>
                  <tr><th scope="colgroup" colSpan={plans.length + 1} className="pb-2 pt-8 text-left font-semibold">{group}</th></tr>
                  {PLAN_FEATURES.filter((f) => f.group === group).map((f) => (
                    <Row key={f.key} label={f.label} hint={f.description}>
                      {plans.map((p) => <Has key={p.id} yes={p.features.includes(f.key)} />)}
                    </Row>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default function PricingPage() {
  usePageMeta();
  const plans = usePlans();

  return (
    <>
      <PricingStage as="h1" plans={plans} title="One fixed price. No cut of your orders." body="Add as many staff, tables and dishes as you like. Plans differ by features and number of stores." className="-mt-[72px] pb-16 pt-28 md:pb-24 lg:-mt-[88px] lg:pt-36" />
      {plans.length > 0 && <Compare plans={plans} />}
      <section className="border-t border-border/70 py-16 md:py-24">
        <div className="container mx-auto grid gap-6 px-4 md:px-8 lg:grid-cols-[15rem_1fr] lg:gap-12">
          <SectionHeading title="Questions" />
          <Questions items={pricingFaqs} />
        </div>
      </section>
      <Cta />
    </>
  );
}
