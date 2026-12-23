'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { purgeUserCaches } from '@/lib/pwa-cache';
import { clearLogoutPendingCookie } from '@/lib/logout-cookie';
import { scrubCredentialsFromAddressBar } from '@/lib/credential-url';

type FormValues = { displayName: string; email: string; password: string };

export function SignupForm() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const [serverError, setServerError] = useState<string | null>(null);
  // An old copy of this page could submit as a GET and land here with the
  // form fields in the URL: take them out of the address bar (#593).
  useEffect(() => {
    scrubCredentialsFromAddressBar();
  }, []);
  const schema = useMemo(
    () =>
      z.object({
        displayName: z.string().trim().min(1, t('validation.nameRequired')).max(80),
        email: z.string().email(t('validation.invalidEmail')),
        password: z.string().min(8, t('validation.passwordMin')),
      }),
    [t],
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    // No defaultValues on purpose: with them, react-hook-form writes '' into
    // each input when it mounts, which erases whatever was typed or autofilled
    // into the server-rendered form before the page hydrated (slow phone, slow
    // network). Without them it adopts what the inputs already hold (#593).
  });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });

    if (res.ok) {
      // A session that expired without a logout leaves the previous user's
      // responses in the service-worker caches (#357).
      clearLogoutPendingCookie();
      await purgeUserCaches();
      // Full navigation clears the client router cache and re-reads the
      // no-store server identity for the newly signed-in account.
      window.location.replace('/');
      return;
    }

    setServerError(t('signup.error'));
  }

  return (
    <Card className="w-full max-w-sm rounded-[24px] border-border bg-card">
      <CardHeader className="gap-1.5 p-5 pb-2 sm:p-6 sm:pb-2">
        <CardTitle className="font-display text-[1.75rem] leading-tight tracking-tight">
          {t('signup.title')}
        </CardTitle>
        <CardDescription>{t('signup.description')}</CardDescription>
      </CardHeader>
      <CardContent className="p-5 pt-2 sm:p-6 sm:pt-2">
        {/* method="post": a submit that fires before hydration is a native one,
            and the default GET would put the password in the URL, the browser
            history and the server access log (#593). */}
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="grid gap-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="displayName" className="rn-label">
              {common('fields.name')}
            </Label>
            <Input
              className="h-12 rounded-xl"
              id="displayName"
              autoComplete="name"
              aria-invalid={errors.displayName ? 'true' : 'false'}
              {...register('displayName')}
            />
            {errors.displayName && (
              <p className="text-sm text-destructive">{errors.displayName.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="email" className="rn-label">
              {common('fields.email')}
            </Label>
            <Input
              className="h-12 rounded-xl"
              id="email"
              type="email"
              autoComplete="email"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={errors.email ? 'true' : 'false'}
              {...register('email')}
            />
            {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="rn-label">
              {common('fields.password')}
            </Label>
            <Input
              className="h-12 rounded-xl"
              id="password"
              type="password"
              autoComplete="new-password"
              aria-invalid={errors.password ? 'true' : 'false'}
              {...register('password')}
            />
            {errors.password && (
              <p className="text-sm text-destructive">{errors.password.message}</p>
            )}
          </div>

          {serverError && (
            <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
              {serverError}
            </p>
          )}

          <button type="submit" className="rn-primary w-full" disabled={isSubmitting}>
            {isSubmitting ? t('signup.submitting') : t('signup.submit')}
          </button>

          <p className="text-center text-sm text-muted-foreground">
            {t('signup.hasAccount')}{' '}
            <Link
              href="/login"
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              {t('signup.signIn')}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
