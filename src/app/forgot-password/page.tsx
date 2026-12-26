'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthShell } from '@/components/auth/auth-shell';
import { FormAlert } from '@/components/auth/form-alert';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

const schema = z.object({
  email: z.string().trim().min(1, 'Email is required.').email('Enter a valid email address.'),
});
type Values = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const email = values.email.trim().toLowerCase();
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      if (error) {
        setFormError(
          /rate limit|too many/i.test(error.message)
            ? 'Too many reset emails requested. Please wait a few minutes and try again.'
            : error.message || 'We could not send the reset email. Please try again.',
        );
        return;
      }
      setSentTo(email);
    } catch (caught) {
      setFormError(
        caught instanceof Error && /not configured|NEXT_PUBLIC_SUPABASE/i.test(caught.message)
          ? 'Authentication is not configured on this deployment yet.'
          : 'We could not reach the authentication service. Please try again.',
      );
    }
  });

  if (sentTo) {
    return (
      <AuthShell>
        <div>
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <MailCheck className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Check your inbox</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            If an account exists for <span className="font-medium text-foreground">{sentTo}</span>, we sent a link to reset
            your password. Open the link on this device to choose a new password.
          </p>
          <div className="mt-7 flex flex-col gap-2.5">
            <Link href="/login" className="contents">
              <Button size="lg" className="w-full">
                Back to sign in
              </Button>
            </Link>
            <Button variant="ghost" size="lg" onClick={() => setSentTo(null)}>
              Use a different email
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-primary">Password help</p>
        <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Forgot your password?</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Enter your account email and we’ll send you a secure link to set a new password.
        </p>
      </div>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'email-error' : undefined}
            {...register('email')}
          />
          <FieldError id="email-error" message={errors.email?.message} />
        </div>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Sending link…' : 'Send reset link'}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm">
        <Link href="/login" className="inline-flex items-center gap-1.5 font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
