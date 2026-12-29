import * as Radio from '@radix-ui/react-radio-group';
import * as Check from '@radix-ui/react-checkbox';
import type { MouseEvent } from 'react';
import { cn } from '@/lib/utils';

/** The strokes of a pen that fills the bubble. */
const Ink = () => (
  <svg viewBox="0 0 28 28" className="ink" aria-hidden="true">
    <path d="M3 7L23 3L4 13L25 9L3 19L26 15L5 25L25 21" pathLength={1} />
  </svg>
);
const look = (square: boolean, chosen: boolean, fresh: boolean) => cn('bubble', square ? 'rounded' : 'rounded-full', chosen && 'is-chosen', chosen && fresh && 'is-fresh');

interface Props {
  letter: string;
  chosen: boolean;
  /** Chosen just now, so the ink is seen running. An answer from before is simply filled. */
  fresh: boolean;
}

/** One bubble of an answer sheet. Inside a RadioGroup. */
export const Bubble = ({ letter, chosen, fresh }: Props) => (
  <Radio.Item value={letter} id={`option-${letter}`} className={look(false, chosen, fresh)}>
    <Ink /><span aria-hidden="true">{letter}</span>
  </Radio.Item>
);

/** The same for questions with more than one correct option. */
export const SquareBubble = ({ letter, chosen, fresh, onClick }: Props & { onClick: (e: MouseEvent) => void }) => (
  <Check.Root checked={chosen} aria-label={`Option ${letter}`} className={look(true, chosen, fresh)} onClick={onClick}>
    <Ink /><span aria-hidden="true">{letter}</span>
  </Check.Root>
);
