import { createElement, useEffect } from 'react';

/** Web: same checkout page in an iframe; it posts its result to the parent window. */
export function PaymentFrame({ url, onMessage }: { url: string; onMessage: (data: string) => void }) {
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (typeof e.data === 'string' && e.data.includes('rb-payment')) onMessage(e.data);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onMessage]);
  return createElement('iframe', { src: url, title: 'Payment', style: { flex: 1, border: 0, width: '100%', height: '100%', background: 'transparent' } });
}
