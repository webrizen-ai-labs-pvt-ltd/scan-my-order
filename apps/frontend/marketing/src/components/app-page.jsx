import { useRef } from 'react';
import { ArrowLeft01Icon, ArrowRight01Icon } from 'hugeicons-react';
import { cn } from '@smo/ui/lib/utils';

// The parts that the pages of our Windows and Android apps share

/** Icon, name and what it is. The children are the way to get it. */
export function AppHeader({ icon, iconClass, name, by, line, children }) {
  return (
    <header className="mx-auto grid max-w-[1184px] gap-7 px-4 md:grid-cols-[176px_1fr] md:gap-10 md:px-8">
      <div className="depth-2 grid h-28 w-28 place-items-center overflow-hidden rounded-[28px] border border-border bg-white md:h-44 md:w-44 md:rounded-[42px]">
        <img src={icon} alt="" width={176} height={176} className={iconClass} />
      </div>
      <div>
        <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-6xl">{name}</h1>
        <p className="mt-3 text-muted-foreground">{by}</p>
        <p className="mb-8 mt-5 max-w-[56ch] text-pretty text-lg leading-relaxed">{line}</p>
        {children}
      </div>
    </header>
  );
}

/** A row of pictures to swipe through. phone: tall pictures in a phone's frame */
export function Pictures({ pictures, phone = false }) {
  const strip = useRef(null);
  const move = (way) => {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    strip.current?.scrollBy({ left: way * strip.current.clientWidth * 0.8, behavior: smooth ? 'smooth' : 'auto' });
  };
  const arrow = 'glass-button glass-button-clear h-11 w-11';
  return (
    <section aria-label="Pictures of the app" className="mt-14 md:mt-20">
      <div ref={strip} tabIndex={0} className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-5 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-yellow-500 md:gap-6 md:px-[max(2rem,calc((100vw-1120px)/2))] [&::-webkit-scrollbar]:hidden">
        {pictures.map((p, i) => (
          <figure key={p.src} className={cn('shrink-0 snap-center', phone ? 'w-[66vw] max-w-[290px]' : 'w-[86vw] md:w-[760px]')}>
            <img
              src={p.src}
              alt={p.alt}
              width={phone ? 720 : 1440}
              height={phone ? 1512 : 900}
              loading={i > (phone ? 3 : 0) ? 'lazy' : 'eager'}
              className={cn('depth-2 w-full bg-muted object-cover', phone ? 'aspect-[720/1512] rounded-[2.4rem] border-[7px] border-zinc-900 dark:border-zinc-700' : 'aspect-[16/10] rounded-2xl border border-border')}
            />
            <figcaption className={cn('mt-3 text-sm text-muted-foreground', phone && 'text-center')}>{p.caption}</figcaption>
          </figure>
        ))}
      </div>
      <div className="mx-auto hidden max-w-[1120px] gap-2 md:flex">
        <button type="button" onClick={() => move(-1)} aria-label="Earlier pictures" className={arrow}><ArrowLeft01Icon size={20} /></button>
        <button type="button" onClick={() => move(1)} aria-label="More pictures" className={arrow}><ArrowRight01Icon size={20} /></button>
      </div>
    </section>
  );
}

export const Block = ({ title, children }) => (
  <section className="border-t border-border py-10 md:grid md:grid-cols-[260px_1fr] md:gap-10 md:py-12">
    <h2 className="mb-5 text-2xl font-semibold tracking-tight">{title}</h2>
    <div>{children}</div>
  </section>
);

export const Points = ({ points }) => (
  <Block title="What it does">
    <ul className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
      {points.map((p) => <li key={p.title}><h3 className="font-semibold">{p.title}</h3><p className="mt-1.5 text-pretty text-muted-foreground">{p.body}</p></li>)}
    </ul>
  </Block>
);

export const Steps = ({ title, steps }) => (
  <Block title={title}>
    <ol className="max-w-[62ch] list-decimal space-y-4 pl-5 marker:font-semibold">{steps.map((s) => <li key={s} className="pl-1.5 text-pretty">{s}</li>)}</ol>
  </Block>
);

/** @param {{ facts: [string, string | undefined][], missing?: string }} o `missing` stands in for a value we don't have */
export const Facts = ({ facts, missing }) => (
  <Block title="Details">
    <dl className="grid gap-x-10 sm:grid-cols-2">
      {facts.map(([name, value]) => (
        <div key={name} className="flex justify-between gap-6 border-b border-border py-3"><dt className="text-muted-foreground">{name}</dt><dd className="text-right font-medium">{value || missing}</dd></div>
      ))}
    </dl>
  </Block>
);
