import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** The person asked their device for less movement. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * The children of a list or grid glide to their new place, and new ones fade in, when `order` changes.
 * React keeps the element of each key, so the element itself tells which one moved.
 */
export function useGlide<T extends HTMLElement>(order: string): RefObject<T> {
  const list = useRef<T>(null);
  const places = useRef<Map<Element, { x: number; y: number }> | null>(null);
  useLayoutEffect(() => {
    if (!list.current) { places.current = null; return; }
    const before = places.current;
    const items = [...list.current.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
    // offsetLeft and offsetTop know nothing of scrolling or of an animation that is still running.
    const after = new Map<Element, { x: number; y: number }>(items.map((c) => [c, { x: c.offsetLeft, y: c.offsetTop }]));
    places.current = after;
    if (!before || calm()) return;
    for (const item of items) {
      const from = before.get(item), to = after.get(item)!;
      if (!from) item.animate([{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
      else if (Math.abs(from.x - to.x) + Math.abs(from.y - to.y) > 1) {
        item.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }], { duration: 380, easing: EASE });
      }
    }
  }, [order]);
  return list;
}

/** A very small movement when `what` changes. The element stays the same, so nothing typed in it is lost. */
export function useNudge<T extends HTMLElement>(what: unknown): RefObject<T> {
  const el = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!calm()) el.current?.animate([{ opacity: 0.35, transform: 'translateX(6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
  }, [what]);
  return el;
}
