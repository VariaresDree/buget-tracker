import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';

const DEBOUNCE_MS = 3000;
const RETRY_MS = 30_000;
const CHECK_MS = 30_000;

/**
 * Pushes local changes to sync a few seconds after they settle. Each new write
 * resets the timer (debounce), so a burst of edits produces one push. Only runs
 * when unlocked and signed in. A failed sync (offline, say) is tried again.
 * Also looks for changes from other devices: regularly while the app is on screen,
 * and at once on returning to it or coming back online.
 */
export function useAutoSync() {
  const dataEpoch = useAppStore((s) => s.dataEpoch);
  const syncEmail = useAppStore((s) => s.syncEmail);
  const lockStatus = useAppStore((s) => s.lockStatus);
  const syncStatus = useAppStore((s) => s.syncStatus);

  useEffect(() => {
    if (lockStatus !== 'unlocked' || !syncEmail) return;
    const dirty =
      useAppStore.getState().dataEpoch !== useAppStore.getState().lastSyncedEpoch;
    // While one runs, wait: this effect runs again when it finishes, which also
    // picks up edits made in the meantime.
    if (syncStatus === 'syncing' || syncStatus === 'passphrase') return;
    const failed = syncStatus === 'error';
    if (!dirty && !failed) return;

    const timer = window.setTimeout(
      () => void useAppStore.getState().runSync(),
      failed ? RETRY_MS : DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [dataEpoch, syncEmail, lockStatus, syncStatus]);

  useEffect(() => {
    if (lockStatus !== 'unlocked') return;
    const check = () => {
      const { syncStatus, runSync } = useAppStore.getState();
      // Waiting for the other passphrase: checking again would reset that form.
      if (syncStatus === 'passphrase') return;
      if (document.visibilityState === 'visible' && navigator.onLine) void runSync();
    };
    const onOnline = async () => {
      const { syncEmail, refreshSyncEmail } = useAppStore.getState();
      // A sign-in that ran out while offline can be renewed now.
      if (!syncEmail) await refreshSyncEmail();
      check();
    };

    const timer = window.setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', onOnline);
    };
  }, [lockStatus]);
}
