import { Component, createRef, type ReactNode } from 'react';
import { calm } from '@/lib/motion';

interface Props { /** What is on the page. */ page: string | undefined; /** Its place, to know if it goes forward or back. */ place: number; children: ReactNode }

const STRIPS = 7, MOST_COPIED = 1100, MS = 520;
const div = (className: string, parent?: HTMLElement) => { const e = document.createElement('div'); e.className = className; parent?.appendChild(e); return e; };

/** A sheet of paper that can bend: strips side by side, each hinged on the one before, each with its part of the old page. */
function paperOf(content: HTMLElement, width: number) {
  const root = div('turning-page');
  root.setAttribute('aria-hidden', 'true');
  root.setAttribute('inert', '');
  content.querySelectorAll('.katex-mathml').forEach((e) => e.remove()); // the hidden half of every formula
  // Copies cost time, and the camera check needs the computer too: a question full of formulas bends in fewer places, or turns stiff.
  const parts = content.getElementsByTagName('*').length, n = parts * STRIPS <= MOST_COPIED ? STRIPS : parts * 4 <= MOST_COPIED ? 4 : 1;
  const fall = div('turning-page__fall', root), wide = width / n, strips: HTMLElement[] = [], shades: HTMLElement[] = [];
  let parent = root;
  for (let k = 0; k < n; k++) {
    const strip = div('turning-page__strip', parent);
    strip.style.width = `${wide}px`;
    strip.style.left = k ? `${wide}px` : '0';
    const front = div('turning-page__front', strip), part = k === n - 1 ? content : (content.cloneNode(true) as HTMLElement);
    Object.assign(part.style, { position: 'absolute', top: '0', left: `${-k * wide}px`, width: `${width}px`, height: '100%' });
    front.appendChild(part);
    div('turning-page__back', strip);
    const shade = div('turning-page__shade', strip), dark = (i: number) => 0.08 + (i / n) * 0.34;
    // Goes on from strip to strip without a seam
    shade.style.background = `linear-gradient(90deg, hsl(40 25% 20% / ${dark(k)}), hsl(40 25% 20% / ${dark(k + 1)}))`;
    shades.push(shade);
    strips.push(strip);
    parent = strip;
  }
  return {
    root,
    play() {
      const time = { duration: MS, fill: 'both' as const };
      fall.animate([{ opacity: 0, transform: 'none' }, { opacity: 0.9, transform: 'scaleX(0.92)', offset: 0.25 }, { opacity: 0.7, transform: 'scaleX(0.45)', offset: 0.6 }, { opacity: 0, transform: 'scaleX(0)', offset: 0.85 }, { opacity: 0, transform: 'scaleX(0)' }], time);
      strips.forEach((s, k) => k && s.animate([
        // The corner is pulled up first; then the air holds it back.
        { transform: 'rotateY(0)', easing: 'ease-out' }, { transform: 'rotateY(-15deg)', offset: 0.3, easing: 'ease-in-out' }, { transform: 'rotateY(-10deg)', offset: 0.55, easing: 'ease-in-out' }, { transform: 'rotateY(5deg)' },
      ], time));
      shades.forEach((s) => s.animate([{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0.5, offset: 0.6 }, { opacity: 0.9 }], time));
      return strips[0].animate([{ transform: 'rotateY(0)', easing: 'cubic-bezier(0.5, 0, 0.7, 0.6)' }, { transform: 'rotateY(-34deg)', offset: 0.45, easing: 'cubic-bezier(0.3, 0.4, 0.6, 1)' }, { transform: 'rotateY(-125deg)' }], time);
    },
  };
}

/**
 * Turns like the page of a question paper. The new page is there at once and can be used at once;
 * only a picture of the old page turns away over it.
 */
export class PageTurn extends Component<Props> {
  private box = createRef<HTMLDivElement>();
  private old: HTMLElement | null = null;

  getSnapshotBeforeUpdate(before: Props) {
    if (before.page === this.props.page || !before.page || !this.box.current || calm()) return null;
    // Going back, and on a small computer: only a light movement.
    if (this.props.place < before.place || (navigator.hardwareConcurrency ?? 4) < 4) return 'light';
    if (this.box.current.getElementsByTagName('*').length > 1400) return 'light';
    return this.box.current.cloneNode(true) as HTMLElement;
  }

  componentDidUpdate(_p: Props, _s: unknown, was: HTMLElement | 'light' | null) {
    const box = this.box.current;
    if (!was || !box) return;
    this.clear();
    if (was === 'light') {
      box.animate([{ opacity: 0.35, transform: 'perspective(1600px) rotateY(-7deg)', transformOrigin: 'left' }, { opacity: 1, transform: 'none', transformOrigin: 'left' }], { duration: 220, easing: 'ease-out' });
      return;
    }
    was.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    was.querySelectorAll('.is-fresh').forEach((e) => e.classList.remove('is-fresh'));
    was.className = 'px-4 py-6 lg:px-6';
    const page = paperOf(was, box.clientWidth);
    box.parentElement!.style.overflow = 'hidden';
    box.parentElement!.appendChild(page.root);
    this.old = page.root;
    const turn = page.play();
    turn.onfinish = turn.oncancel = () => { if (this.old === page.root) this.clear(); };
  }

  componentWillUnmount() { this.clear(); }
  private clear() {
    if (this.old?.parentElement) this.old.parentElement.style.overflow = '';
    this.old?.remove();
    this.old = null;
  }

  render() {
    return (
      <div className="relative flex flex-1 flex-col bg-card">
        <div ref={this.box} className="flex-1 px-4 py-6 lg:px-6">{this.props.children}</div>
      </div>
    );
  }
}
