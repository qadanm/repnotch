import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { loadMachinePreferences } from '@/lib/machines-preferences-server';
import { PreferencesForm } from '@/components/machines/preferences-form';

export const metadata: Metadata = { title: 'Training preferences' };

export default async function TrainingPreferencesPage() {
  const t = await getTranslations('machines.preferences');
  const { userId } = await requireSession();
  const preferences = await loadMachinePreferences(userId);
  return (
    <main className="flex-1 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <Link
          href="/more"
          className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold underline underline-offset-4"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('back')}
        </Link>
        <header className="grid gap-1">
          <h1 className="font-display text-[2.125rem] leading-[1.09] tracking-tight sm:text-[2.5rem]">
            {t('title')}
          </h1>
          <p className="max-w-prose text-[15px] leading-relaxed text-muted-foreground">
            {t('subtitle')}
          </p>
        </header>
        <PreferencesForm userId={userId} initialPreferences={preferences} />
      </div>
    </main>
  );
}
