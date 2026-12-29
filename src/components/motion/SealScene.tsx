import { DrawnTick } from './DrawnTick';
import { Scene3D } from './Scene3D';

const NONE = {};
const load = () => import('@/three/envelope');

/** The exam is handed in: the sheet goes into its envelope and is sealed. */
export const SealScene = () => (
  <Scene3D load={load} props={NONE} className="mb-4 h-52 sm:h-60" simple={<div className="flex h-full items-center justify-center"><DrawnTick /></div>} />
);
