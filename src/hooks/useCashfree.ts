import { useCallback, useEffect, useState } from 'react';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Cashfree: any;
  }
}

interface CheckoutOptions {
  paymentSessionId: string;
  redirectTarget?: '_self' | '_blank' | '_modal';
}

const SDK = 'https://sdk.cashfree.com/js/v3/cashfree.js';

/** Loads Cashfree's own payment script and opens its checkout. */
export const useCashfree = () => {
  const [isLoaded, setIsLoaded] = useState(() => !!window.Cashfree);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (window.Cashfree) return;
    let script = document.querySelector<HTMLScriptElement>(`script[src="${SDK}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = SDK;
      document.body.appendChild(script);
    }
    const loaded = () => setIsLoaded(true);
    const failed = () => {
      script?.remove(); // so that opening the page again tries again
      setLoadError(true);
    };
    script.addEventListener('load', loaded);
    script.addEventListener('error', failed);
    return () => {
      script?.removeEventListener('load', loaded);
      script?.removeEventListener('error', failed);
    };
  }, []);

  const checkout = useCallback(async (options: CheckoutOptions, environment: 'sandbox' | 'production') => {
    if (!window.Cashfree) throw new Error('The payment page could not be loaded. Reload this page and try again.');
    return await window.Cashfree({ mode: environment }).checkout({ redirectTarget: '_self', ...options });
  }, []);

  return { isLoaded, loadError, checkout };
};
