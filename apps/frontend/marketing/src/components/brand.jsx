import { Link } from 'react-router-dom';

/** Logo and name. Shared by the navigation and the footer. */
export function Brand({ onClick }) {
  return (
    <Link
      to="/"
      onClick={onClick}
      aria-label="Scan My Order, home"
      className="inline-flex h-11 items-center gap-2.5 whitespace-nowrap rounded-md text-[19px] font-bold tracking-[-0.02em] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img src="/logo.png" alt="" width={34} height={34} className="h-[34px] w-[34px] object-contain" />
      Scan My Order
    </Link>
  );
}
