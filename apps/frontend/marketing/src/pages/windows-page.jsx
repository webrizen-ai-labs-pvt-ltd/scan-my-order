import { useEffect, useRef, useState } from 'react';
import { ArrowLeft01Icon, ArrowRight01Icon } from 'hugeicons-react';
import { WindowsInstall } from '../components/windows-install';
import { windowsApp } from '../data/windows-app';
import { usePageMeta } from '../lib/use-page-meta';
import { getApp } from '../lib/windows-app';

const size = (bytes) => `${Math.round(bytes / 1e6)} MB`;

function Pictures() {
  const strip = useRef(null);
  const move = (way) => {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    strip.current?.scrollBy({ left: way * strip.current.clientWidth * 0.8, behavior: smooth ? 'smooth' : 'auto' });
  };
  const arrow = 'grid h-11 w-11 place-items-center rounded-full border border-border bg-background hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500';
  return (
    <section aria-label="Pictures of the app" className="mt-14 md:mt-20">
      <div ref={strip} tabIndex={0} className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-5 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-yellow-500 md:gap-6 md:px-[max(2rem,calc((100vw-1120px)/2))] [&::-webkit-scrollbar]:hidden">
        {windowsApp.pictures.map((p, i) => (
          <figure key={p.src} className="w-[86vw] shrink-0 snap-center md:w-[760px]">
            <img src={p.src} alt={p.alt} width={1440} height={900} loading={i ? 'lazy' : 'eager'} className="depth-2 aspect-[16/10] w-full rounded-2xl border border-border bg-muted object-cover" />
            <figcaption className="mt-3 text-sm text-muted-foreground">{p.caption}</figcaption>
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

const Block = ({ title, children }) => (
  <section className="border-t border-border py-10 md:grid md:grid-cols-[260px_1fr] md:gap-10 md:py-12">
    <h2 className="mb-5 text-2xl font-semibold tracking-tight">{title}</h2>
    <div>{children}</div>
  </section>
);

export default function WindowsPage() {
  usePageMeta({ title: 'Scan My Order OS for Windows', description: windowsApp.line });
  const [app, setApp] = useState({ state: 'loading', value: null });
  useEffect(() => {
    let here = true;
    getApp().then((value) => here && setApp({ state: 'ready', value }), () => here && setApp({ state: 'failed', value: null }));
    return () => { here = false; };
  }, []);
  const known = app.value;
  const facts = [
    ['Version', known?.version],
    ['Download size', known && size(known.size)],
    ...windowsApp.facts,
  ];

  return (
    <article className="pb-20 pt-12 md:pt-20">
      <header className="mx-auto grid max-w-[1184px] gap-7 px-4 md:grid-cols-[176px_1fr] md:gap-10 md:px-8">
        <div className="depth-2 grid h-28 w-28 place-items-center rounded-[28px] border border-border bg-white md:h-44 md:w-44 md:rounded-[42px]">
          <img src="/logo.png" alt="" width={104} height={104} className="h-16 w-16 object-contain md:h-[104px] md:w-[104px]" />
        </div>
        <div>
          <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-6xl">Scan My Order OS</h1>
          <p className="mt-3 text-muted-foreground">Webrizen AI Labs, for Windows 10 and 11</p>
          <p className="mb-8 mt-5 max-w-[56ch] text-pretty text-lg leading-relaxed">{windowsApp.line}</p>
          {/* A failed look at the version must not stop a customer: the download itself says if there is a problem */}
          <WindowsInstall app={app.state === 'ready' ? known : { waiting: true }} />
        </div>
      </header>

      <Pictures />

      <div className="mx-auto mt-14 max-w-[1184px] px-4 md:px-8">
        <Block title="What it does">
          <ul className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {windowsApp.points.map((p) => <li key={p.title}><h3 className="font-semibold">{p.title}</h3><p className="mt-1.5 text-pretty text-muted-foreground">{p.body}</p></li>)}
          </ul>
        </Block>
        {known?.notes?.length > 0 && (
          <Block title="What’s new">
            <p className="mb-3 font-semibold">Version {known.version}</p>
            <ul className="list-disc space-y-1.5 pl-5 marker:text-yellow-500">{known.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </Block>
        )}
        <Block title="How to install">
          <ol className="max-w-[62ch] list-decimal space-y-4 pl-5 marker:font-semibold">{windowsApp.steps.map((s) => <li key={s} className="pl-1.5 text-pretty">{s}</li>)}</ol>
        </Block>
        <Block title="Details">
          <dl className="grid gap-x-10 sm:grid-cols-2">
            {facts.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-6 border-b border-border py-3"><dt className="text-muted-foreground">{name}</dt><dd className="text-right font-medium">{value || (app.state === 'loading' ? 'Loading' : 'Not available now')}</dd></div>
            ))}
          </dl>
        </Block>
      </div>
    </article>
  );
}
