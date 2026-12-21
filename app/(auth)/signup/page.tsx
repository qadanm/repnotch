import { getTranslations } from 'next-intl/server';
import { SignupForm } from '@/components/auth/signup-form';

export async function generateMetadata() {
  const t = await getTranslations('auth.signup');
  return { title: t('title') };
}

export default async function SignupPage() {
  const t = await getTranslations('auth.signup');
  return (
    <>
      <h1 className="sr-only">{t('title')}</h1>
      <SignupForm />
    </>
  );
}
