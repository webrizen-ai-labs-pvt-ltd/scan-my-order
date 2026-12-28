import { Link } from 'react-router-dom';
import { cn } from '@smo/ui/lib/utils';

// The glass itself is drawn in index.css (.glass-button)
const LOOK = {
  main: 'glass-button glass-button-mesh',
  quiet: 'glass-button glass-button-clear',
  danger: 'glass-button glass-button-danger',
};
const classesFor = (look, small, className) => cn(LOOK[look], small ? 'h-11 px-5 text-sm' : 'h-[52px] px-8 text-base', className);

/** The site's button-shaped link: `to` for pages here, `href` for anywhere else */
export function Action({ to, href, look = 'main', small = false, className, children, ...props }) {
  const classes = classesFor(look, small, className);
  return to ? <Link to={to} className={classes} {...props}>{children}</Link> : <a href={href} className={classes} {...props}>{children}</a>;
}

/** The same look for something that acts on this page */
export function Button({ look = 'main', small = false, type = 'button', className, ...props }) {
  return <button type={type} className={classesFor(look, small, className)} {...props} />;
}
