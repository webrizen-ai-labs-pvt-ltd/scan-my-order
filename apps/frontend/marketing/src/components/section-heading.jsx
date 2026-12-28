import { cn } from '@smo/ui/lib/utils';

export function SectionHeading({ title, body, as: Tag = 'h2', className }) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <Tag className="font-elsie text-[2.1rem] leading-[1.1] text-balance md:text-5xl">{title}</Tag>
      {body && <p className="mt-4 text-pretty text-base text-muted-foreground md:text-lg">{body}</p>}
    </div>
  );
}
