import { cn } from '@smo/ui/lib/utils';

const FOCUS = { left: 'object-left-top', right: 'object-right-top' };

/**
 * A real screenshot of the product. Phones get a tighter crop (`focus` says which side matters),
 * because the whole screen would be too small to read there.
 */
export function Screen({ src, alt, focus = 'left', eager = false, className }) {
  return (
    <div className={cn('overflow-hidden rounded-xl border border-foreground/15 bg-zinc-950 shadow-2xl shadow-black/30 md:rounded-2xl', className)}>
      <img
        src={src}
        alt={alt}
        width={1920}
        height={1200}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className={cn('aspect-[4/5] h-auto w-full object-cover sm:aspect-[8/5]', FOCUS[focus])}
      />
    </div>
  );
}

export function Phone({ src, alt, eager = false, className }) {
  return (
    <div className={cn('overflow-hidden rounded-[1.6rem] border-[5px] border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 lg:rounded-[2.2rem] lg:border-[7px]', className)}>
      <img src={src} alt={alt} width={780} height={1600} loading={eager ? 'eager' : 'lazy'} decoding="async" className="h-auto w-full" />
    </div>
  );
}
