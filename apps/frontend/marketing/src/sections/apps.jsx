import { Link } from 'react-router-dom';
import calls from '../assets/android/calls.webp';
import order from '../assets/android/order.webp';
import { Phone } from '../components/screen';
import { SectionHeading } from '../components/section-heading';

const Way = ({ title, note, to, link, children }) => (
  <div className="mt-8 max-w-lg">
    <h3 className="text-2xl font-semibold tracking-tight">{title}</h3>
    <p className="mt-2 text-pretty text-foreground/75">{children}</p>
    <p className="mt-3 text-sm text-muted-foreground">{note}</p>
    <Link to={to} className="mt-1 inline-flex min-h-[44px] items-center font-medium underline underline-offset-4 hover:text-primary">{link}</Link>
  </div>
);

/** The two ways to run it. They keep separate orders, so they are shown as a choice and never as one system. */
export function Apps() {
  return (
    <section id="apps" className="scroll-mt-28">
      <SectionHeading title="Online, or on your own PC" body="Choose what suits each outlet." />
      <div className="mt-10 grid gap-x-14 gap-y-14 lg:grid-cols-[1fr_1.45fr]">
        <div className="flex flex-col">
          <div className="apps-stage">
            <Phone src={order} alt="The Android app: a new order for table 7" className="w-[42%] max-w-[205px]" />
            <Phone src={calls} alt="The Android app: a guest at table 12 asks for water" className="-ml-[7%] mb-[-4%] w-[46%] max-w-[225px]" />
          </div>
          <Way title="Online, on any device" note="The app is free with your account" to="/android" link="See the Android app">
            Use the browser on any computer, and the Android app for your waiters and kitchen. Every order shows on all of them at once.
          </Way>
        </div>
        <div className="flex flex-col">
          <div className="apps-stage">
            <div className="apps-pc"><img src="/windows-app/kitchen.webp" alt="The Windows app’s kitchen screen with six orders" width={1440} height={900} loading="lazy" decoding="async" /></div>
          </div>
          <Way title="On your own PC" note="Included with paid plans" to="/windows" link="See the Windows app">
            When the internet drops, billing doesn’t. Bills, kitchen tickets and reports run on your PC, and phones and tablets join over your Wi-Fi.
          </Way>
        </div>
      </div>
      <p className="mt-8 border-t border-border pt-5 text-sm text-muted-foreground">The two keep separate orders, so use one of them in each outlet.</p>
    </section>
  );
}
