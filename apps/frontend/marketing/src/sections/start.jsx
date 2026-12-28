import { steps } from '../data/site';
import { SectionHeading } from '../components/section-heading';

export function Start() {
  return (
    <section id="how-it-works" className="scroll-mt-28">
      <div>
        <SectionHeading title="Getting started" />
        <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
          {steps.map((step, i) => (
            <li key={step.title} className="border-t-2 border-primary pt-5">
              <h3 className="text-lg font-semibold">{i + 1}. {step.title}</h3>
              <p className="mt-2 text-pretty text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
