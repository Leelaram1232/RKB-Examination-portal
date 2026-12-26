import { cn } from '@/lib/utils';

export const Loading = ({ label = 'Loading', className }: { label?: string; className?: string }) => (
  <div className={cn('flex min-h-[40vh] items-center justify-center gap-3 text-sm text-muted-foreground', className)} role="status">
    <span className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
    {label}...
  </div>
);
