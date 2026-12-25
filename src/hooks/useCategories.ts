import { useEffect } from 'react';
import { listCategories } from '../db/repo';
import { reportLoadFailure, useAppStore } from '../store/useAppStore';

/** Reload the store's category cache from the repo (call after category CRUD). */
export async function refreshCategories(): Promise<void> {
  const { sessionKey, setCategories } = useAppStore.getState();
  const categories = await listCategories();
  // Locked in the meantime: nothing decrypted may reach the store.
  if (useAppStore.getState().sessionKey === sessionKey) setCategories(categories);
}

/** Decrypted categories, loading them on first use after unlock. */
export function useCategories() {
  const categories = useAppStore((s) => s.categories);
  const lockStatus = useAppStore((s) => s.lockStatus);
  const loadFailed = useAppStore((s) => s.loadFailed);

  useEffect(() => {
    if (lockStatus === 'unlocked' && categories === null && !loadFailed) {
      refreshCategories().catch(reportLoadFailure);
    }
  }, [lockStatus, categories, loadFailed]);

  return categories ?? [];
}
