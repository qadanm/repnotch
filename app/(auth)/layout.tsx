import { LanguageSelector } from '@/components/shared/language-selector';
import { RepnotchLogo } from '@/components/shared/repnotch-logo';

// Layout for authentication routes: editorial log-in panel on wide screens,
// calm single column on phones. The selector image is generated editorial
// artwork for Repnotch, not a photo of the user's gym.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-[#090a09] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        {/* eslint-disable-next-line @next/next/no-img-element -- static local editorial artwork */}
        <img
          src="/brand/selector.jpg"
          alt=""
          className="absolute inset-0 size-full object-cover object-[center_38%]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/85" />
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- static local SVG brand asset */}
          <img src="/brand/repnotch-paper.svg" alt="Repnotch" className="h-auto w-56" />
        </div>
        <div className="relative max-w-lg">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.045em] text-white/85">
            Machine training log
          </p>
          <p className="mt-4 font-display text-5xl leading-[1.02] tracking-tight">
            Your last set, right where you left it.
          </p>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/80">
            Remember the seat, pad and pin for every machine. Work around busy equipment without
            losing a set.
          </p>
        </div>
      </aside>
      <main className="relative flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-14">
        <div className="absolute right-3 top-3 z-10">
          <LanguageSelector showLabel />
        </div>
        <div className="flex flex-col items-center gap-2">
          <div className="lg:hidden">
            <RepnotchLogo />
          </div>
          <p className="rn-label">Machine training log</p>
        </div>
        {children}
      </main>
    </div>
  );
}
