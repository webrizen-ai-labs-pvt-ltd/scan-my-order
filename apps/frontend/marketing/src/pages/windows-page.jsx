import { useEffect, useState } from 'react';
import { AppHeader, Block, Facts, Pictures, Points, Steps } from '../components/app-page';
import { WindowsInstall } from '../components/windows-install';
import { windowsApp } from '../data/windows-app';
import { usePageMeta } from '../lib/use-page-meta';
import { getApp } from '../lib/windows-app';

const size = (bytes) => `${Math.round(bytes / 1e6)} MB`;

export default function WindowsPage() {
  usePageMeta();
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
      <AppHeader icon="/logo.png" iconClass="h-16 w-16 object-contain md:h-[104px] md:w-[104px]" name="Scan My Order OS" by="Webrizen AI Labs, for Windows 10 and 11" line={windowsApp.line}>
        {/* A failed look at the version must not stop a customer: the download itself says if there is a problem */}
        <WindowsInstall app={app.state === 'ready' ? known : { waiting: true }} />
      </AppHeader>
      <Pictures pictures={windowsApp.pictures} />
      <div className="mx-auto mt-14 max-w-[1184px] px-4 md:px-8">
        <Points points={windowsApp.points} />
        {known?.notes?.length > 0 && (
          <Block title="What’s new">
            <p className="mb-3 font-semibold">Version {known.version}</p>
            <ul className="list-disc space-y-1.5 pl-5 marker:text-yellow-500">{known.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </Block>
        )}
        <Steps title="How to install" steps={windowsApp.steps} />
        <Facts facts={facts} missing={app.state === 'loading' ? 'Loading' : 'Not available now'} />
      </div>
    </article>
  );
}
