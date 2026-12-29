import type { ReactNode } from 'react';
import { DrawnTick } from '@/components/motion/DrawnTick';
import { cn } from '@/lib/utils';
import { PublicLayout } from './PublicLayout';

interface Props {
  title: ReactNode;
  /** Something is finished: a tick draws itself. */
  done?: boolean;
  intro?: ReactNode;
  /** 'form' for a login or a message, 'wide' for longer pages. */
  size?: 'form' | 'wide';
  children?: ReactNode;
}

/** One white panel on a public page: a login, a message or a form. */
export const Panel = ({ title, done, intro, size = 'form', children }: Props) => (
  <PublicLayout>
    <div className={cn('mx-auto px-4 py-8 sm:py-12', size === 'form' ? 'max-w-lg' : 'max-w-3xl')}>
      <section className="arrive-self rounded-md border bg-card p-5 sm:p-8">
        {done && <DrawnTick />}
        <h1 className="text-2xl font-semibold">{title}</h1>
        {intro && <div className="mt-2 text-muted-foreground">{intro}</div>}
        {children && <div className="mt-6">{children}</div>}
      </section>
    </div>
  </PublicLayout>
);

/** The same panel without the website's menu, for the pages around an exam. */
export const BarePanel = ({ title, done, top, children }: { title: ReactNode; done?: boolean; /** Instead of the tick or the logo. */ top?: ReactNode; children: ReactNode }) => (
  <div className="flex min-h-screen items-center justify-center bg-background p-4">
    <main className="arrive-self w-full max-w-lg rounded-md border bg-card p-6 sm:p-8">
      {top ?? (done ? <DrawnTick /> : <img src="/icon-192.png" alt="RKB" width={48} height={48} className="mb-5" />)}
      <h1 className="text-2xl font-semibold">{title}</h1>
      <div className="mt-4 space-y-5">{children}</div>
    </main>
  </div>
);
