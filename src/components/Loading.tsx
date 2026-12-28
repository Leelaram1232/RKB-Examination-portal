import { cn } from '@/lib/utils';

const Bar = ({ className }: { className: string }) => <span className={cn('shimmer block rounded', className)} />;

/** The outline of what is coming. It shows only when loading takes a moment. With a className it fits a small place. */
export const Loading = ({ label = 'Loading', className }: { label?: string; className?: string }) => (
  <div className={cn('late mx-auto w-full max-w-6xl', className && 'flex flex-col justify-center p-4', className)} role="status">
    <span className="sr-only">{label}...</span>
    <div aria-hidden="true" className="space-y-3">
      {!className && (
        <>
          <Bar className="h-9 w-44" />
          <div className="grid grid-cols-2 gap-3 py-2 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Bar key={i} className="h-20" />)}</div>
        </>
      )}
      {[100, 92, 97, ...(className ? [] : [88, 95])].map((w) => <span key={w} className="block" style={{ width: `${w}%` }}><Bar className={className ? 'h-6' : 'h-12'} /></span>)}
    </div>
  </div>
);
