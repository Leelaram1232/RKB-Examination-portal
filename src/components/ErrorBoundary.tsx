import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** The website was updated while this page was open, so the files it knows are gone. Loading it again brings the new ones. */
const isOldPage = (e: Error) => /dynamically imported module|importing a module script|module script failed|preload CSS|MIME type/i.test(e.message);
const RELOADED = 'rkb-reloaded-at';
const mayReload = () => {
  try { return Date.now() - Number(sessionStorage.getItem(RELOADED) || 0) > 30_000; } catch { return false; }
};

/**
 * Catches render errors so a bug in one page shows a recoverable message
 * instead of a blank white screen (important mid-exam).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isOldPage(error) && navigator.onLine && mayReload()) {
      sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
      return;
    }
    console.error('[ErrorBoundary] Uncaught render error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="max-w-md w-full rounded-lg border bg-card p-6 text-center space-y-4">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">
            This page hit an unexpected error. If you are taking an exam, your saved answers are safe —
            reload the page to continue.
          </p>
          <button
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
