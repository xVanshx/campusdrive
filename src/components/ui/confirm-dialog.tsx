'use client';

import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { CircleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './button';

/**
 * Accessible confirmation dialog used for destructive actions. `onConfirm` may
 * be async: the dialog shows a pending state, stays open on failure and shows
 * the error inline (never a fake success).
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  pendingLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (pending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const handleConfirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The action could not be completed. Please try again.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <AlertDialogPrimitive.Content className="pointer-events-auto relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl shadow-zinc-950/20 outline-none data-[state=open]:animate-dialog-in sm:max-w-md sm:rounded-2xl">
            <div className="flex items-start gap-4">
              <span
                className={
                  destructive
                    ? 'flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive'
                    : 'flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary'
                }
              >
                <CircleAlert className="size-5" />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <AlertDialogPrimitive.Title className="text-base font-semibold tracking-[-0.01em] text-foreground">
                  {title}
                </AlertDialogPrimitive.Title>
                <AlertDialogPrimitive.Description asChild>
                  <div className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</div>
                </AlertDialogPrimitive.Description>
              </div>
            </div>

            {error ? (
              <p role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/8 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AlertDialogPrimitive.Cancel asChild>
                <Button variant="outline" disabled={pending}>
                  {cancelLabel}
                </Button>
              </AlertDialogPrimitive.Cancel>
              <Button
                variant={destructive ? 'destructive' : 'default'}
                loading={pending}
                onClick={handleConfirm}
                data-testid="confirm-action"
              >
                {pending ? pendingLabel ?? confirmLabel : confirmLabel}
              </Button>
            </div>
          </AlertDialogPrimitive.Content>
        </div>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
