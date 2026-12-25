import { useEffect } from 'react';
import Dexie from 'dexie';
import { readTransactions } from '../db/repo';
import { reportLoadFailure, useAppStore } from '../store/useAppStore';

let running = false;

/**
 * Bring the store's decrypted transactions up to date with the database. Every
 * write bumps `dataEpoch` (see the table hooks in repo.ts), so none has to ask
 * for this; it repeats until it has caught up with writes made meanwhile.
 */
async function refreshTransactions(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const { sessionKey, dataEpoch, transactionsEpoch, loadFailed } = useAppStore.getState();
      if (!sessionKey || loadFailed || transactionsEpoch === dataEpoch) return;
      const result = await readTransactions().catch(() => null);
      // Locked, or under a new passphrase, since: these must not reach the store.
      if (useAppStore.getState().sessionKey !== sessionKey) continue;
      if (result) useAppStore.setState({ ...result, transactionsEpoch: dataEpoch });
      else reportLoadFailure();
    }
  } finally {
    running = false;
  }
}

/** Keeps `transactions` in the store current. Used once, by the app shell. */
export function useTransactionLoader(): void {
  useEffect(() => {
    // A write announces itself from inside its own transaction; read outside it.
    const refresh = () => void Dexie.ignoreTransaction(refreshTransactions);
    refresh();
    return useAppStore.subscribe(refresh);
  }, []);
}
