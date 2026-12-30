import { useEffect, useState } from 'react';
import { reloadApp } from '../lib/otherCopies';
import { useAppStore } from '../store/useAppStore';

const LOOK_AGAIN_MS = 60 * 60_000;

/**
 * Starts a new version by itself. The browser fetches one in the background, but a page
 * already open keeps running the old code, and an installed app can stay open for days.
 * Restarting locks the vault, so it happens where that costs nothing: on the lock screen.
 */
export function useAppUpdate(): void {
  const [ready, setReady] = useState(false);
  const locked = useAppStore((s) => s.lockStatus === 'locked');
  const message = useAppStore((s) => s.error);
  // Locking sends unsynced edits on the way out; restarting would cut that short.
  const uploading = useAppStore(
    (s) =>
      s.syncEmail !== null &&
      s.dataEpoch !== s.lastSyncedEpoch &&
      s.syncStatus !== 'error' &&
      s.syncStatus !== 'passphrase',
  );

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;

    // Taking over a page that had none is the first visit, not an update.
    let hadVersion = worker.controller !== null;
    const onTakeOver = () => {
      if (hadVersion) setReady(true);
      hadVersion = true;
    };
    // Opening the app looks for a new version; one left open has to look now and then.
    let lookedAt = Date.now();
    const onReturn = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lookedAt < LOOK_AGAIN_MS) return;
      lookedAt = Date.now();
      worker
        .getRegistration()
        .then((registration) => registration?.update())
        .catch(() => {}); // offline: next time
    };

    worker.addEventListener('controllerchange', onTakeOver);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      worker.removeEventListener('controllerchange', onTakeOver);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, []);

  useEffect(() => {
    if (!ready || !locked || message || uploading) return;
    // Someone is about to unlock: the next lock will do.
    if (document.activeElement instanceof HTMLInputElement) return;
    reloadApp();
  }, [ready, locked, message, uploading]);
}
