import { usePageMeta } from '../lib/use-page-meta';
import { legal } from '../data/site';

/**
 * Shared layout for the legal pages: title, last-updated date, a contents list and numbered sections.
 * @param {{ title: string, description: string, intro: React.ReactNode, sections: { id: string, title: string, body: React.ReactNode }[] }} props
 */
export function LegalPage({ title, description, intro, sections }) {
  usePageMeta({ title: `${title} — Scan My Order`, description });

  return (
    <article className="container mx-auto max-w-3xl px-4 pb-24 pt-28 md:px-8 md:pt-36">
      <header className="border-b border-border/60 pb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Legal</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-balance md:text-5xl">{title}</h1>
        <p className="mt-4 text-sm text-muted-foreground">Last updated {legal.updated}</p>
        <div className="mt-6 space-y-4 text-base leading-relaxed text-muted-foreground text-pretty">{intro}</div>
      </header>

      <nav aria-label="Contents" className="mt-8 rounded-xl border border-border/60 bg-background/60 p-5">
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Contents</h2>
        <ol className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="inline-flex min-h-[32px] items-center hover:text-yellow-700 dark:hover:text-yellow-400">
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-10 space-y-12">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-28">
            <h2 className="text-xl font-semibold tracking-tight">{i + 1}. {s.title}</h2>
            <div className="legal-prose mt-4 space-y-4 text-[15px] leading-relaxed text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_li]:pl-1 [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
              {s.body}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}

/** The grievance officer's contact block, shown on both legal pages */
export function GrievanceOfficer() {
  return (
    <div className="rounded-xl border border-border/60 bg-background/60 p-5 not-italic">
      <p className="font-semibold text-foreground">Grievance Officer</p>
      <p>{legal.company}</p>
      <p>
        Email: <a href={`mailto:${legal.grievanceEmail}`}>{legal.grievanceEmail}</a>
      </p>
      <p className="mt-2 text-sm">
        Please put “Grievance” in the subject line and include your name, how to reach you, and the store or account the
        complaint is about. We acknowledge every complaint within 24 hours and aim to resolve it within 15 days of receiving it.
      </p>
    </div>
  );
}
