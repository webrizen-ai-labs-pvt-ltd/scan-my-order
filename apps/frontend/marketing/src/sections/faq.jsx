import { Link } from 'react-router-dom';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@smo/ui';
import { faqs } from '../data/site';
import { SectionHeading } from '../components/section-heading';

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-28">
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr] lg:gap-12">
        <SectionHeading title="Questions" />
        <Accordion type="single" collapsible className="border-t border-border">
          {faqs.map((f, i) => (
            <AccordionItem key={f.q} value={`faq-${i}`} className="border-border">
              <AccordionTrigger className="min-h-[60px] py-4 text-left text-base font-medium hover:no-underline md:text-lg">{f.q}</AccordionTrigger>
              <AccordionContent className="max-w-[65ch] text-base leading-relaxed text-muted-foreground">
                {f.a}
                {f.link && <> <Link to={f.link.to} className="font-medium text-foreground underline underline-offset-4">{f.link.label}</Link></>}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
