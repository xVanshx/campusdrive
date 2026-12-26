'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthShell } from '@/components/auth/auth-shell';
import { FormAlert } from '@/components/auth/form-alert';
import { PasswordInput } from '@/components/auth/password-input';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/input';
import { safeNextPath } from '@/lib/redirect';
import { createClient } from '@/lib/supabase/client';

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Email is required.').email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [formError, setFormError] = useState<string | null>(searchParams.get('error') === 'auth_callback' ? 'That sign-in link is invalid or has expired. Please try again.' : null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });
      if (error) {
        setFormError(
          error.message === 'Invalid login credentials'
            ? 'Incorrect email or password. Check your details and try again.'
            : /email not confirmed/i.test(error.message)
              ? 'Confirm your email address first — check your inbox for the verification link.'
              : error.message || 'We could not sign you in. Please try again.',
        );
        return;
      }
      toast.success('Welcome back!');
      const next = safeNextPath(searchParams.get('next'), '/app');
      router.replace(next);
      router.refresh();
    } catch (caught) {
      setFormError(
        caught instanceof Error && /not configured|NEXT_PUBLIC_SUPABASE/i.test(caught.message)
          ? 'Authentication is not configured on this deployment yet.'
          : 'We could not reach the authentication service. Please try again.',
      );
    }
  });

  return (
    <AuthShell>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-primary">Welcome back</p>
        <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Sign in to CampusDrive</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Pick up right where you left off — your workspaces are waiting.</p>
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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/forgot-password" className="text-xs font-medium text-primary underline-offset-4 hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : undefined}
            {...register('password')}
          />
          <FieldError id="password-error" message={errors.password?.message} />
        </div>

        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} data-testid="login-submit">
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to CampusDrive?{' '}
        <Link href="/register" className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
