import { useRef, useState } from 'react';
import { showError, useAppStore } from '../store/useAppStore';

/**
 * Guard an async action against re-entry (double-tapping Save). `run` ignores
 * calls made while one is still in flight; `busy` drives the disabled state. A
 * failure is shown to the user, and cleared when they try again.
 */
export function useBusy(): [boolean, (action: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // state alone lags a same-tick second tap

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    useAppStore.setState({ error: null });
    try {
      await action();
    } catch (err) {
      showError(err);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return [busy, run];
}
