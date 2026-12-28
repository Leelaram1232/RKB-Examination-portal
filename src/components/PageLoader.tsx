/** The whole window while the site itself starts. */
export const PageLoader = () => (
  <div className="flex min-h-dvh items-center justify-center bg-background" role="status" aria-label="Loading">
    <span className="relative flex h-20 w-20 items-center justify-center">
      <span className="absolute inset-0 animate-spin rounded-full border-2 border-border border-t-gold" />
      <img src="/icon-192.png" alt="" width={44} height={44} />
    </span>
  </div>
);
