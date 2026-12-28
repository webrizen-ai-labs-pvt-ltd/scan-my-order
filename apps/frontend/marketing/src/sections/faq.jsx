import { Questions } from '../components/questions';
import { SectionHeading } from '../components/section-heading';
import { faqs } from '../data/site';

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-28">
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr] lg:gap-12">
        <SectionHeading title="Questions" />
        <Questions items={faqs} />
      </div>
    </section>
  );
}
