import icon from '../assets/android/icon.webp';
import { Action } from '../components/action';
import { AppHeader, Facts, Pictures, Points, Steps } from '../components/app-page';
import { androidApp } from '../data/android-app';
import { usePageMeta } from '../lib/use-page-meta';

export default function AndroidPage() {
  usePageMeta();
  return (
    <article className="pb-20 pt-12 md:pt-20">
      <AppHeader icon={icon} iconClass="h-full w-full object-cover" name="Scan My Order Lite" by="Webrizen AI Labs, for Android phones" line={androidApp.line}>
        {androidApp.store ? <Action href={androidApp.store}>Get the app</Action> : <Action to="/contact?about=android">Ask us for the app</Action>}
        <p className="mt-4 max-w-[52ch] text-pretty text-sm text-muted-foreground">For restaurants that use Scan My Order online. The menu, staff and reports stay in the web dashboard. On an iPhone, your staff can use the browser.</p>
      </AppHeader>
      <Pictures pictures={androidApp.pictures} phone />
      <div className="mx-auto mt-14 max-w-[1184px] px-4 md:px-8">
        <Points points={androidApp.points} />
        <Steps title="How to get it" steps={androidApp.steps} />
        <Facts facts={androidApp.facts} />
      </div>
    </article>
  );
}
