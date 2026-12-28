import { Action } from '../components/action';

export function Hero() {
  return (
    <div className="walk-words max-w-xl">
      <h1 className="font-elsie text-[2.6rem] leading-[1.05] text-balance sm:text-6xl lg:text-[4.2rem]">Run the counter, kitchen and tables together.</h1>
      <p className="mt-5 text-pretty text-lg text-foreground/80 md:text-xl">Restaurant billing software with QR ordering, a kitchen screen and stock. A fixed price, and no cut of your orders.</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Action to="/contact">Start free trial</Action>
        <Action to="/pricing" look="quiet">See pricing</Action>
      </div>
      <p className="mt-4 text-sm text-foreground/70">Free for 14 days. We set up your account with you.</p>
    </div>
  );
}
