import Link from 'next/link';
import { cn } from '@/lib/utils';

interface Props {
  className?: string;
  href?: string;
  /** Accessible name for the surrounding link when the logo is a home link. */
  linkLabel?: string;
}

// Repnotch wordmark: ink on light surfaces, paper on dark surfaces. Minimum
// full signature width is 110 CSS px, so the default h-7 (≈136 px wide) stays
// above the minimum on every screen; use the symbol below that size.
export function RepnotchLogo({ className, href, linkLabel }: Props) {
  const mark = (
    <span className={cn('inline-flex items-center', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static local SVG brand asset */}
      <img
        src="/brand/repnotch-ink.svg"
        alt="Repnotch"
        width={537}
        height={110}
        className="h-7 w-auto dark:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- static local SVG brand asset */}
      <img
        src="/brand/repnotch-paper.svg"
        alt="Repnotch"
        width={537}
        height={110}
        className="hidden h-7 w-auto dark:block"
      />
    </span>
  );
  if (!href) return mark;
  return (
    <Link
      href={href}
      aria-label={linkLabel}
      className="inline-flex min-h-11 min-w-11 items-center rounded-md"
    >
      {mark}
    </Link>
  );
}
