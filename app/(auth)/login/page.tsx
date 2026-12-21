import { getTranslations } from 'next-intl/server';
import { LoginForm } from '@/components/auth/login-form';

export async function generateMetadata() {
  const t = await getTranslations('auth.login');
  return { title: t('title') };
}

export default async function LoginPage() {
  const t = await getTranslations('auth.login');
  return (
    <>
      <h1 className="sr-only">{t('title')}</h1>
      <LoginForm />
    </>
  );
}
