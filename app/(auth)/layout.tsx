import { getTranslations } from 'next-intl/server';
import { LanguageSelector } from '@/components/shared/language-selector';
import { RepnotchLogo } from '@/components/shared/repnotch-logo';
// Static imports let signed-out visitors load the illustration from /_next/static.
import gymScene from '@/public/repnotch/machines/phase7/editorial-gym.webp';

// Auth layout: calm single column on phones; on wide screens a warm,
// contained editorial gym scene and product promise sit beside the form.
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('auth.brand');
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
      <aside className="hidden flex-col justify-between gap-8 border-r border-border bg-card p-10 lg:flex xl:p-14">
        <RepnotchLogo href="/" linkLabel="Repnotch" />
        <div className="grid gap-6">
          <div className="overflow-hidden rounded-[24px] border border-border bg-[#f6f3ee]">
            {/* eslint-disable-next-line @next/next/no-img-element -- local original editorial artwork */}
            <img
              src={gymScene.src}
              alt=""
              width={gymScene.width}
              height={gymScene.height}
              className="h-64 w-full object-cover"
            />
          </div>
          <div className="grid max-w-md gap-3">
            <p className="rn-label">{t('eyebrow')}</p>
            <h2 className="text-balance font-display text-[2.5rem] leading-[1.04] tracking-tight [overflow-wrap:anywhere]">
              {t('title')}
            </h2>
            <p className="text-[15px] leading-relaxed text-muted-foreground">{t('body')}</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t('note')}</p>
      </aside>
      <main className="relative flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-16 sm:px-8">
        <div className="absolute right-3 top-3 z-10">
          <LanguageSelector showLabel />
        </div>
        <div className="flex flex-col items-center gap-2 lg:hidden">
          <RepnotchLogo />
          <p className="text-balance text-center font-display text-lg font-bold leading-tight tracking-tight">
            {t('title')}
          </p>
        </div>
        {children}
      </main>
    </div>
  );
}
