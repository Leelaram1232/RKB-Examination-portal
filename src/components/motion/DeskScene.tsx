import { Scene3D } from './Scene3D';

const NONE = {};
const load = () => import('@/three/desk');

/** The answer sheet as a still picture. */
const Sheet = () => (
  <svg viewBox="0 0 220 200" className="absolute inset-0 h-full w-full" aria-hidden="true">
    <g transform="rotate(-6 110 100)">
      <rect x="55" y="18" width="110" height="164" rx="2" className="fill-card stroke-border" />
      <rect x="66" y="30" width="88" height="3" className="fill-gold" />
      {Array.from({ length: 9 }, (_, r) => [0, 1, 2, 3].map((c) => (
        <circle key={`${r}${c}`} cx={82 + c * 18} cy={52 + r * 14} r="4.2" className={[2, 0, 3, 1, 1, 2, 0, 3, 1][r] === c ? 'fill-foreground' : 'fill-none stroke-border'} />
      )))}
    </g>
  </svg>
);

export const DeskScene = ({ className }: { className?: string }) => <Scene3D load={load} props={NONE} simple={<Sheet />} className={className} />;
