import { cn } from '@smo/ui/lib/utils';
import { PlanCards } from './plans';

/** The plans on glass, in front of the huge word and a ribbon of warm light. Always dark. */
export function PricingStage({ plans, title, body, as: Tag = 'h2', className, children }) {
  return (
    <div className={cn('pricing-stage dark text-foreground', className)}>
      <svg aria-hidden="true" className="pricing-ribbon" viewBox="0 0 1200 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="ribbon-glow" gradientUnits="userSpaceOnUse" x1="850" y1="0" x2="330" y2="1000">
            <stop offset="0" stopColor="#b3320c" /><stop offset="0.3" stopColor="#f07a12" /><stop offset="0.6" stopColor="#a52a0a" /><stop offset="1" stopColor="#f59a1e" />
          </linearGradient>
          <linearGradient id="ribbon-core" gradientUnits="userSpaceOnUse" x1="850" y1="0" x2="330" y2="1000">
            <stop offset="0" stopColor="#ff9a2e" stopOpacity="0.5" /><stop offset="0.22" stopColor="#ffe2a0" /><stop offset="0.5" stopColor="#ff8a24" stopOpacity="0.35" /><stop offset="0.75" stopColor="#fff0cc" /><stop offset="1" stopColor="#ffb648" />
          </linearGradient>
          <filter id="ribbon-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="38" /></filter>
          <filter id="ribbon-sharp" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="13" /></filter>
          <filter id="ribbon-grain"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.9 -0.28" /></filter>
        </defs>
        <g fill="none" strokeLinecap="round">
          <path d="M800 -120 C 980 160, 900 400, 640 560 S 270 830, 330 1130" stroke="url(#ribbon-glow)" strokeWidth="210" filter="url(#ribbon-soft)" />
          <path d="M728 -120 C 905 170, 820 380, 585 530 S 195 830, 250 1130" stroke="url(#ribbon-core)" strokeWidth="34" filter="url(#ribbon-sharp)" />
        </g>
        <rect width="1200" height="1000" filter="url(#ribbon-grain)" opacity="0.55" />
      </svg>

      <div className="container relative mx-auto px-4 md:px-8">
        <Tag className="max-w-xl text-balance font-elsie text-[2.1rem] leading-[1.1] md:text-5xl">{title}</Tag>
        {body && <p className="mt-4 max-w-md text-pretty text-base text-foreground/75 md:text-lg">{body}</p>}
        <p aria-hidden="true" className="pricing-word">Pricing</p>
        <PlanCards plans={plans} />
        {children}
      </div>
    </div>
  );
}
