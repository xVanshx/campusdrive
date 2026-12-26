'use client';

import { Check, Copy, Link2, ShieldCheck, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/auth/form-alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import { rememberShareLink } from '@/lib/client/share-cache';
import { formatCountdown, formatDateTime } from '@/lib/format';

type CreatedLink = {
  id: string;
  fileId: string;
  fileName: string;
  url: string;
  createdAt: string;
  expiresAt: string;
};

export function ShareDialog({
  file,
  open,
  onOpenChange,
  onCreated,
}: {
  file: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}) {
  const [link, setLink] = useState<CreatedLink | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setLink(null);
      setError(null);
      setCopied(false);
      setCreating(false);
    }
  }, [open, file?.id]);

  useEffect(() => {
    if (!open || !link) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open, link]);

  const create = async () => {
    if (!file || creating) return;
    setCreating(true);
    setError(null);
    try {
      const data = await apiFetch<{ share: CreatedLink }>(`/api/files/${file.id}/share`, { method: 'POST' });
      setLink(data.share);
      setNow(Date.now());
      // Remember the URL for this browser session so the Shared Links page can copy it.
      rememberShareLink(data.share.id, { url: data.share.url, expiresAt: data.share.expiresAt, fileName: data.share.fileName });
      toast.success('Share link created — it expires in 10 minutes');
      onCreated?.();
    } catch (caught) {
      setError(clientErrorMessage(caught, 'The share link could not be created. Please try again.'));
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      toast.success('Link copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.select();
        try {
          if (document.execCommand('copy')) {
            setCopied(true);
            toast.success('Link copied to clipboard');
            setTimeout(() => setCopied(false), 2000);
            return;
          }
        } catch {
          // fall through to the manual hint below
        }
      }
      toast.error('Could not copy automatically. Select the link and copy it manually.');
    }
  };

  const remaining = link ? Math.max(0, Date.parse(link.expiresAt) - now) : 0;
  const expired = Boolean(link) && remaining <= 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share “{file?.name ?? 'file'}”</DialogTitle>
          <DialogDescription>
            Create a temporary public link. Anyone who opens it can download the current version — no account needed.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {error ? <FormAlert>{error}</FormAlert> : null}

          {!link ? (
            <ul className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
              <li className="flex items-start gap-3">
                <Timer className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <span className="font-medium text-foreground">Expires in exactly 10 minutes.</span>{' '}
                  <span className="text-muted-foreground">After that the link stops working, and you can revoke it sooner.</span>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <span className="font-medium text-foreground">Only a hash is stored.</span>{' '}
                  <span className="text-muted-foreground">CampusDrive never keeps the link itself, so copy it now.</span>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <Link2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <span className="font-medium text-foreground">Signed download.</span>{' '}
                  <span className="text-muted-foreground">Visitors are redirected to a short-lived signed URL, so storage stays private.</span>
                </span>
              </li>
            </ul>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="share-link-url" className="text-sm font-medium text-foreground">
                  Public link
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="share-link-url"
                    ref={inputRef}
                    readOnly
                    value={link.url}
                    data-testid="share-url"
                    onFocus={(event) => event.currentTarget.select()}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-muted/40 px-3 font-mono text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                  />
                  <Button variant="outline" onClick={copy} disabled={expired} data-testid="copy-share-link">
                    {copied ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>

              <div
                className={
                  expired
                    ? 'flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/10 p-4'
                    : 'flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4'
                }
                role="status"
              >
                <Timer className={expired ? 'mt-0.5 size-4 shrink-0 text-destructive' : 'mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400'} aria-hidden="true" />
                <div className="text-sm">
                  {expired ? (
                    <>
                      <p className="font-medium text-destructive">This link has expired</p>
                      <p className="mt-0.5 text-muted-foreground">Create a new link to share the file again.</p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium text-foreground">
                        Active · expires in <span className="font-mono tabular-nums" data-testid="share-countdown">{formatCountdown(remaining)}</span>
                      </p>
                      <p className="mt-0.5 text-muted-foreground">Expires at {formatDateTime(link.expiresAt)}</p>
                    </>
                  )}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                For security, this is the only time the link is shown. CampusDrive stores just a hash of the token — if you
                close this dialog, you&apos;ll need to generate a fresh link (or copy it from Shared Links in this browser
                session).
              </p>
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          {!link ? (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={create} loading={creating} disabled={!file} data-testid="create-share-link">
                {creating ? 'Creating link…' : 'Create share link'}
              </Button>
            </>
          ) : (
            <>
              {expired ? (
                <Button variant="outline" onClick={() => setLink(null)}>
                  New link settings
                </Button>
              ) : null}
              <Button onClick={() => onOpenChange(false)} data-testid="share-done">
                Done
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
