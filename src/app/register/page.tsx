'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthShell } from '@/components/auth/auth-shell';
import { FormAlert } from '@/components/auth/form-alert';
import { PasswordInput } from '@/components/auth/password-input';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name.').max(80, 'That name is too long.'),
    email: z.string().trim().min(1, 'Email is required.').email('Enter a valid email address.'),
    password: z.string().min(8, 'Use at least 8 characters.').max(72, 'Passwords can be at most 72 characters.'),
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type RegisterValues = z.infer<typeof registerSchema>;

function RegisterForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });
  const passwordValue = watch('password');
  const strength = passwordValue.length >= 12 ? 'Strong' : passwordValue.length >= 8 ? 'Good' : null;

  const callbackUrl = () => `${window.location.origin}/auth/callback?next=/onboarding`;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        options: { data: { full_name: values.fullName.trim() }, emailRedirectTo: callbackUrl() },
      });
      if (error) {
        setFormError(
          /already registered|already exists/i.test(error.message)
            ? 'An account with this email already exists. Try signing in instead.'
            : /password/i.test(error.message)
              ? error.message
              : error.message || 'We could not create your account. Please try again.',
        );
        return;
      }
      if (data.session) {
        toast.success('Account created. Let’s set up your workspace.');
        router.replace('/onboarding');
        router.refresh();
        return;
      }
      // Email confirmation is enabled on the Supabase project.
      setAwaitingEmail(values.email.trim().toLowerCase());
    } catch (caught) {
      setFormError(
        caught instanceof Error && /not configured|NEXT_PUBLIC_SUPABASE/i.test(caught.message)
          ? 'Authentication is not configured on this deployment yet.'
          : 'We could not reach the authentication service. Please try again.',
      );
    }
  });

  const resend = async () => {
    if (!awaitingEmail) return;
    setResending(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resend({ type: 'signup', email: awaitingEmail, options: { emailRedirectTo: callbackUrl() } });
      if (error) toast.error(error.message || 'Could not resend the email. Try again in a minute.');
      else toast.success('Verification email sent.');
    } catch {
      toast.error('Could not resend the email right now.');
    } finally {
      setResending(false);
    }
  };

  if (awaitingEmail) {
    return (
      <AuthShell>
        <div>
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <MailCheck className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Check your inbox</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            We sent a verification link to <span className="font-medium text-foreground">{awaitingEmail}</span>. Open it to
            activate your account and set up your first workspace.
          </p>
          <div className="mt-7 flex flex-col gap-2.5">
            <Button variant="outline" size="lg" loading={resending} onClick={resend}>
              Resend verification email
            </Button>
            <Button variant="ghost" size="lg" onClick={() => setAwaitingEmail(null)}>
              Use a different email
            </Button>
          </div>
          <p className="mt-7 text-center text-sm text-muted-foreground">
            Already verified?{' '}
            <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-primary">Get started</p>
        <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.025em] text-foreground">Create your account</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Free for ABES clubs, departments and societies. No credit card, ever.
        </p>
      </div>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
        {formError ? <FormAlert>{formError}</FormAlert> : null}

        <div className="space-y-1.5">
          <Label htmlFor="fullName">Full name</Label>
          <Input
            id="fullName"
            autoComplete="name"
            placeholder="e.g. Vansh Saxena"
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={errors.fullName ? 'fullName-error' : undefined}
            {...register('fullName')}
          />
          <FieldError id="fullName-error" message={errors.fullName?.message} />
        </div>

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
            {strength ? (
              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">{strength} password</span>
            ) : (
              <span className="text-[11px] text-muted-foreground">At least 8 characters</span>
            )}
          </div>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="Create a password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : undefined}
            {...register('password')}
          />
          <FieldError id="password-error" message={errors.password?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            placeholder="Repeat your password"
            aria-invalid={errors.confirmPassword ? true : undefined}
            aria-describedby={errors.confirmPassword ? 'confirmPassword-error' : undefined}
            {...register('confirmPassword')}
          />
          <FieldError id="confirmPassword-error" message={errors.confirmPassword?.message} />
        </div>

        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} data-testid="register-submit">
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return <RegisterForm />;
}
