import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowDown01Icon } from 'hugeicons-react';
import { cn } from '@smo/ui/lib/utils';

/** A menu entry that opens a small panel with a few pages. Escape, a click elsewhere or leaving it closes the panel. */
export function NavGroup({ label, items, icons, className }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  const id = useId();
  const { pathname } = useLocation();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={box} className="relative" onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={cn(className, 'gap-1.5')}>
        {label}
        <ArrowDown01Icon size={15} aria-hidden="true" className={cn('transition-transform duration-200', open && 'rotate-180')} />
      </button>
      <ul id={id} className={cn('menu-panel absolute left-1/2 top-full mt-2 w-[21rem] -translate-x-1/2 rounded-[24px] border border-foreground/10 bg-card p-2 shadow-2xl shadow-black/30', !open && 'hidden')}>
        {items.map(({ to, label: name, hint }) => {
          const Icon = icons[to];
          return (
            <li key={to}>
              <Link to={to} onClick={() => setOpen(false)} aria-current={to === pathname ? 'page' : undefined} className="flex min-h-[64px] items-center gap-3.5 rounded-[18px] px-2.5 text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span aria-hidden="true" className="glass-button glass-button-clear h-11 w-11 shrink-0 rounded-[14px]">{Icon && <Icon size={20} />}</span>
                <span><span className="block font-semibold leading-tight">{name}</span><span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{hint}</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
