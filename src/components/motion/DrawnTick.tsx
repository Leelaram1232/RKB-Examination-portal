/** A tick that draws itself: something is done. */
export const DrawnTick = () => (
  <svg viewBox="0 0 48 48" width={56} height={56} fill="none" aria-hidden="true" className="drawn-tick mb-4 text-success">
    <circle cx="24" cy="24" r="21" stroke="hsl(var(--gold))" strokeWidth="3" pathLength={1} />
    <path d="M14.5 25l6.5 6.5L34 18" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
  </svg>
);
