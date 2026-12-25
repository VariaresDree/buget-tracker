import { useEffect } from 'react';
import { listAccounts } from '../db/repo';
import { reportLoadFailure, useAppStore } from '../store/useAppStore';

/** Reload the store's account cache from the repo (call after any account CRUD). */
export async function refreshAccounts(): Promise<void> {
  const { sessionKey, setAccounts } = useAppStore.getState();
  const accounts = await listAccounts();
  // Locked in the meantime: nothing decrypted may reach the store.
  if (useAppStore.getState().sessionKey === sessionKey) setAccounts(accounts);
}

/** Decrypted accounts, loading them on first use after unlock. */
export function useAccounts() {
  const accounts = useAppStore((s) => s.accounts);
  const lockStatus = useAppStore((s) => s.lockStatus);
  const loadFailed = useAppStore((s) => s.loadFailed);

  useEffect(() => {
    if (lockStatus === 'unlocked' && accounts === null && !loadFailed) {
      refreshAccounts().catch(reportLoadFailure);
    }
  }, [lockStatus, accounts, loadFailed]);

  return accounts ?? [];
}
