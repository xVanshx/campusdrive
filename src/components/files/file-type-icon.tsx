import { FileText, FileType2, Image as ImageIcon, type LucideIcon } from 'lucide-react';
import type { AllowedExtension } from '@/config/app-config';
import { cn } from '@/lib/utils';

const TYPE_STYLES: Record<AllowedExtension, { tile: string; Icon: LucideIcon; label: string }> = {
  pdf: { tile: 'bg-rose-500/10 text-rose-600 dark:text-rose-400', Icon: FileText, label: 'PDF' },
  png: { tile: 'bg-sky-500/10 text-sky-600 dark:text-sky-400', Icon: ImageIcon, label: 'PNG' },
  jpg: { tile: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', Icon: ImageIcon, label: 'JPG' },
  docx: { tile: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400', Icon: FileType2, label: 'DOCX' },
};

const SIZES = {
  sm: 'size-8 rounded-lg [&_svg]:size-4',
  md: 'size-10 rounded-xl [&_svg]:size-5',
  lg: 'size-14 rounded-2xl [&_svg]:size-7',
};

export function FileTypeIcon({ type, size = 'md', className }: { type: AllowedExtension; size?: keyof typeof SIZES; className?: string }) {
  const style = TYPE_STYLES[type];
  const Icon = style.Icon;
  return (
    <span
      aria-hidden="true"
      className={cn('flex shrink-0 items-center justify-center ring-1 ring-inset ring-black/[0.04] dark:ring-white/[0.06]', SIZES[size], style.tile, className)}
    >
      <Icon strokeWidth={1.9} />
    </span>
  );
}

export function fileTypeLabel(type: AllowedExtension): string {
  return TYPE_STYLES[type].label;
}
