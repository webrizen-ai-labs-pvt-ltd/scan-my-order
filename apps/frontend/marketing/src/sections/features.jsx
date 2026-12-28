import { featureGroups } from '../data/site';
import { SectionHeading } from '../components/section-heading';

export function Features() {
  return (
    <section id="features" className="scroll-mt-28">
      <div>
        <SectionHeading title="What you can do with it" />
        <div className="mt-8">
          {featureGroups.map((group) => (
            <div key={group.title} className="border-t border-border py-8 lg:grid lg:grid-cols-[19rem_1fr] lg:gap-14 lg:py-10">
              <h3 className="text-xl font-semibold tracking-tight">{group.title}</h3>
              <dl className="mt-5 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:mt-0">
                {group.items.map(([name, text]) => (
                  <div key={name}>
                    <dt className="font-medium">{name}</dt>
                    <dd className="mt-0.5 text-pretty text-sm text-muted-foreground">{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">Some of these depend on your plan. The pricing page shows which.</p>
      </div>
    </section>
  );
}
