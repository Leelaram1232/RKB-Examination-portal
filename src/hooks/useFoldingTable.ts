import { useEffect, useLayoutEffect, useRef } from 'react';

const WIDE = 960; // a table with this much room stays a table and scrolls when it has to

/** Turns the rows of a table into cards when they do not fit beside each other. The look is in index.css (.fold-table). */
export function useFoldingTable() {
  const box = useRef<HTMLDivElement>(null);

  const fold = useRef(() => {
    const el = box.current, table = el?.querySelector('table');
    if (!el || !table || !el.clientWidth) return;
    el.removeAttribute('data-folded');
    if (el.clientWidth >= WIDE || table.scrollWidth <= el.clientWidth + 1) return;
    const names = [...table.querySelectorAll<HTMLElement>('thead th')].map((th) => (th.querySelector('.sr-only, [role=checkbox]') || /^actions?$/i.test(th.textContent?.trim() ?? '') ? '' : th.textContent?.trim() ?? ''));
    // The student or the exam is the title of the card and needs no name.
    const title = names.findIndex((n) => /^(student|exam|person|question|section)$/i.test(n));
    if (title >= 0) names[title] = '';
    table.querySelectorAll<HTMLTableRowElement>('tbody > tr').forEach((row) => [...row.cells].forEach((cell, i) => {
      cell.toggleAttribute('data-title', i === title);
      if (names[i] && cell.colSpan === 1) cell.dataset.label = names[i];
      else delete cell.dataset.label;
    }));
    el.setAttribute('data-folded', '');
  }).current;

  useLayoutEffect(fold, [fold]); // before it is seen; later changes come from the observers below
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = 0;
    const size = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; fold(); } });
    size.observe(el);
    // Once for all changes of one moment, still before they are seen. A tick in a box changes no width.
    const inBox = (n: Node) => !!(n instanceof Element ? n : n.parentElement)?.closest('[role=checkbox]');
    const rows = new MutationObserver((changes) => { if (!changes.every((c) => inBox(c.target))) fold(); });
    rows.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { size.disconnect(); rows.disconnect(); };
  }, [fold]);

  return box;
}
