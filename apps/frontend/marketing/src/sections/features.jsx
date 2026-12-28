import { Link } from 'react-router-dom';
import { featureGroups } from '../data/site';
import { topics } from '../data/topics';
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
        <p className="mb-5 border-t border-border pt-6 text-pretty leading-[2]">Read more about {topics.map((t, i) => <span key={t.path}>{i > 0 && (i === topics.length - 1 ? ' and ' : ', ')}<Link to={t.path} className="whitespace-nowrap font-medium underline underline-offset-4">{t.name.replace(/^(?!QR)./, (c) => c.toLowerCase())}</Link></span>)}.</p>
        <p className="text-sm text-muted-foreground">Some of these depend on your plan. The pricing page shows which.</p>
      </div>
    </section>
  );
}
