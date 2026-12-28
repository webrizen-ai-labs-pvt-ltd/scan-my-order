import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AndroidIcon, ArrowRight01Icon, ComputerIcon, DashboardSquare01Icon, HelpCircleIcon, Invoice01Icon, SmartPhone01Icon } from 'hugeicons-react';
import { AnimatedThemeToggler } from '@smo/ui';
import { cn } from '@smo/ui/lib/utils';
import { navLinks, links } from '../data/site';
import { useCurrentLink } from '../lib/use-current-link';
import { Action } from './action';
import { isNight } from '../lib/night';
import { Brand } from './brand';
import { NavGroup } from './nav-group';

const focusRing = 'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const linkClass = cn('flex h-11 items-center whitespace-nowrap text-[15px] font-medium transition-colors', focusRing);
const quiet = 'text-muted-foreground hover:text-foreground';
const themeButton = 'glass-button glass-button-clear h-11 w-11 border-0 bg-transparent text-foreground hover:bg-transparent hover:text-foreground';

const ICONS = { '/#product': SmartPhone01Icon, '/#features': DashboardSquare01Icon, '/pricing': Invoice01Icon, '/windows': ComputerIcon, '/android': AndroidIcon, '/#faq': HelpCircleIcon };

/**
 * Logo and links straight on the page, with no bar. Once the page scrolls, the page's own colour
 * fades in behind them so they stay readable. Below 1024px the links move into a panel that
 * drops from the top, only as tall as it needs to be.
 */
export function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef(null);
  const { pathname } = useLocation();
  const current = useCurrentLink();
  const close = () => setOpen(false);
  const night = isNight(pathname);
  const pageMark = (to) => (to === pathname ? 'page' : undefined);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // While the menu covers the page: no scrolling behind it, Escape closes it, and so does a wider window
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    const wide = window.matchMedia('(min-width: 1024px)');
    const onWide = () => setOpen(false);
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [open]);

  return (
    <>
    <div aria-hidden="true" onClick={close} className={cn('fixed inset-0 z-30 bg-black/60 transition-opacity duration-300 lg:hidden', !open && 'pointer-events-none opacity-0')} />
    <header className={cn('sticky top-0 z-40 transition-colors duration-300', open ? 'bg-card' : scrolled && (night ? 'bg-background/70 backdrop-blur-lg [@media(pointer:coarse)]:bg-background/90 [@media(pointer:coarse)]:backdrop-blur-none' : 'bg-background'))}>
      <nav aria-label="Primary" className={cn('container mx-auto flex items-center justify-between px-4 transition-[height] duration-300 md:px-8', scrolled ? 'h-16 lg:h-[72px]' : 'h-[72px] lg:h-[88px]')}>
        <Brand onClick={close} />

        <div className="hidden items-center lg:flex">
          <ul className="flex items-center gap-6 xl:gap-8">
            {navLinks.map(({ to, label, pages }) => (
              <li key={label}>
                {pages
                  ? <NavGroup label={label} items={pages} icons={ICONS} className={cn(linkClass, current === to || pages.some((p) => p.to === current) ? 'text-foreground' : quiet)} />
                  : <Link to={to} aria-current={pageMark(to)} className={cn(linkClass, current === to ? 'text-foreground' : quiet)}>{label}</Link>}
              </li>
            ))}
          </ul>
          <div className="ml-5 flex items-center gap-2.5 border-l border-foreground/20 pl-5 xl:ml-8 xl:pl-8">
            {!night && <AnimatedThemeToggler className={themeButton} />}
            <Action href={links.admin} look="quiet" small>Sign in</Action>
            <Action to="/contact" small>Start free trial</Action>
          </div>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Action to="/contact" small className={cn('hidden', !open && 'sm:inline-flex')}>Start free trial</Action>
          {open && !night && <AnimatedThemeToggler className={themeButton} />}
          <button
            ref={menuButton}
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
            className={cn('-mr-2.5 grid h-11 w-11 place-items-center', focusRing)}
          >
            <span aria-hidden="true" className="relative block h-2.5 w-6">
              <span className={cn('absolute inset-x-0 top-0 h-0.5 bg-foreground transition-transform duration-300', open && 'translate-y-1 rotate-45')} />
              <span className={cn('absolute inset-x-0 bottom-0 h-0.5 bg-foreground transition-transform duration-300', open && '-translate-y-1 -rotate-45')} />
            </span>
          </button>
        </div>
      </nav>

      <div
        id="mobile-menu"
        className={cn(
          'menu-panel absolute inset-x-0 top-full overflow-y-auto rounded-b-[28px] border-b border-foreground/10 bg-card shadow-2xl shadow-black/40 lg:hidden',
          scrolled ? 'max-h-[calc(100dvh-4rem)]' : 'max-h-[calc(100dvh-72px)]',
          !open && 'hidden'
        )}
      >
        <div className="container mx-auto px-3 pb-5 pt-1 md:px-7">
          <ul className="grid sm:grid-cols-2 sm:gap-x-4">
            {navLinks.flatMap((link) => link.pages || link).map(({ to, label, hint }) => {
              const Icon = ICONS[to];
              const here = current === to;
              return (
                <li key={to}>
                  <Link
                    to={to}
                    onClick={close}
                    aria-current={pageMark(to)}
                    className={cn('flex min-h-[68px] items-center gap-3.5 rounded-[18px] px-2 transition-colors active:bg-foreground/[0.06]', here && 'bg-foreground/[0.05]', focusRing)}
                  >
                    <span aria-hidden="true" className={cn('glass-button h-11 w-11 shrink-0 rounded-[14px]', here ? 'glass-button-mesh' : 'glass-button-clear')}>
                      {Icon && <Icon size={20} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-semibold leading-tight">{label}</span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{hint}</span>
                    </span>
                    <ArrowRight01Icon size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 grid grid-cols-[1fr_1.5fr] gap-2.5 border-t border-foreground/10 px-1 pt-4">
            <Action href={links.admin} look="quiet" small className="h-12 px-3 text-[15px]">Sign in</Action>
            <Action to="/contact" small onClick={close} className="h-12 px-3 text-[15px]">Start free trial</Action>
          </div>
        </div>
      </div>
    </header>
    </>
  );
}
