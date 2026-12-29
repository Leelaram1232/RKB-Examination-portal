import type { PointerEvent } from 'react';
import { calm } from '@/lib/motion';

const move = (e: PointerEvent<HTMLElement>) => {
  if (e.pointerType === 'touch' || calm()) return;
  const el = e.currentTarget, r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  el.style.setProperty('--rx', `${(0.5 - y) * 7}deg`);
  el.style.setProperty('--ry', `${(x - 0.5) * 7}deg`);
  el.style.setProperty('--lx', `${x * 100}%`);
  el.style.setProperty('--ly', `${y * 100}%`);
};
const back = (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg'); };
/** Spread on a card: it leans to the mouse a little and catches the light. The look is `.tilt` in index.css. */
export const tilt = { onPointerMove: move, onPointerLeave: back };
