import { useEffect, useRef } from 'react';
import { sparkle } from '../lib/motion';
import { showToast } from '../store/useAppStore';

/**
 * Good news, one message per achievement. Only one that joins the list while the
 * screen is open is news; those there from the start were achieved before.
 */
export function useCelebrate(messages: string[]): void {
  const known = useRef(messages);
  useEffect(() => {
    const fresh = messages.find((message) => !known.current.includes(message));
    known.current = messages;
    if (fresh === undefined) return;
    showToast(fresh);
    sparkle();
  });
}
