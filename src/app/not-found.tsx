import { FileQuestion } from 'lucide-react';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { LogoMark } from '@/components/brand';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 text-center">
      <LogoMark className="size-11 rounded-xl" />
      <span className="mt-6 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <FileQuestion className="size-6" aria-hidden="true" />
      </span>
      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.09em] text-primary">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-foreground">This page doesn&apos;t exist</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        The page you&apos;re looking for may have been moved, or the link is incorrect. Your files are safe in your workspaces.
      </p>
      <div className="mt-7 flex flex-col gap-2 sm:flex-row">
        <Link href="/" className={buttonClasses('default', 'md')}>
          Back to home
        </Link>
        <Link href="/app" className={buttonClasses('outline', 'md')}>
          Go to my workspace
        </Link>
      </div>
    </div>
  );
}
