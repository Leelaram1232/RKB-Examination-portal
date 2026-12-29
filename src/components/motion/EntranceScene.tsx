import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Scene3D } from './Scene3D';

const load = () => import('@/three/entrance');

/** Your desk as a still picture. */
const Desk = ({ lit }: { lit: boolean }) => (
  <svg viewBox="0 0 600 180" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden="true">
    <rect width="600" height="180" className="fill-secondary" />
    <path d="M215 62L150 180H420L262 72z" className="fill-gold transition-opacity duration-700" opacity={lit ? 0.35 : 0} />
    <rect x="130" y="140" width="340" height="12" rx="2" className="fill-foreground/80" />
    <path d="M285 138l12-10h70l12 10z" className="fill-card stroke-border" />
    <path d="M190 140h40M210 140l-18-52 42-34" fill="none" strokeWidth="5" className="stroke-foreground" />
    <path d="M222 44l38 18-10 18-40-20z" className="fill-foreground" />
  </svg>
);

/** The exam hall before the exam. The lamp on the desk goes on when everything is ready. */
export function EntranceScene({ lit, className }: { lit: boolean; className?: string }) {
  const props = useMemo(() => ({ lit }), [lit]);
  return <Scene3D load={load} props={props} simple={<Desk lit={lit} />} className={cn('h-44 overflow-hidden rounded-md border sm:h-60', className)} />;
}
