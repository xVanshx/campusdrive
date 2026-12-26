'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthShell } from '@/components/auth/auth-shell';
import { FormAlert } from '@/components/auth/form-alert';
import { PasswordInput } from '@/components/auth/password-input';
import { Button } from '@/components/ui/button';
import { FieldError, Label } from '@/components/ui/input';
import { Spinner } from '@/components/ui/skeleton';
import { createClient } from '@/lib/supabase/client';

const schema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters.').max(72, 'Passwords can be at most 72 characters.'),
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
type Values = z.infer<typeof schema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const [sessionState, setSessionState] = useState<'checking' | 'ready' | 'missing'>('checking');
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: '', confirmPassword: '' } });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        if (!active) return;
        setSessionState(data.user ? 'ready' : 'missing');
      } catch {
        if (active) setSessionState('missing');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password: values.password });
      if (error) {
        setFormError(
          /same password|should be different/i.test(error.message)
            ? 'Choose a password that is different from your current one.'
            : error.message || 'We could not update your password. Please request a new reset link.',
        );
        return;
      }
      toast.success('Password updated. You are signed in.');
      router.replace('/app');
      router.refresh();
    } catch {
      setFormError('We could not reach the authentication service. Please try again.');
    }
  });

  if (sessionState === 'checking') {
    return (
      <AuthShell>
        <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
          <Spinner />
          Checking your reset link…
        </div>
      </AuthShell>
    );
  }

  if (sessionState === 'missing') {
    return (
      <AuthShell>
        <div>
          <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <KeyRound className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Reset link needed</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            This password reset link is invalid, has expired, or was opened in a different browser. Request a fresh link to
            continue.
          </p>
          <div className="mt-7 flex flex-col gap-2.5">
            <Link href="/forgot-password" className="contents">
              <Button size="lg" className="w-full">
                Request a new reset link
              </Button>
            </Link>
            <Link href="/login" className="contents">
              <Button variant="ghost" size="lg" className="w-full">
                Back to sign in
              </Button>
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-primary">Almost there</p>
        <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Choose a new password</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          You’re verified. Pick a strong password you haven’t used before.
        </p>
      </div>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="password">New password</Label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : undefined}
            {...register('password')}
          />
          <FieldError id="password-error" message={errors.password?.message} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            placeholder="Repeat your new password"
            aria-invalid={errors.confirmPassword ? true : undefined}
            aria-describedby={errors.confirmPassword ? 'confirmPassword-error' : undefined}
            {...register('confirmPassword')}
          />
          <FieldError id="confirmPassword-error" message={errors.confirmPassword?.message} />
        </div>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Updating password…' : 'Update password'}
        </Button>
      </form>
    </AuthShell>
  );
}
