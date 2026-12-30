import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown'] as const;

/** Locks the vault after `settings.autoLockMinutes` without user activity. */
export function useAutoLock() {
  const lockStatus = useAppStore((s) => s.lockStatus);
  const autoLockMinutes = useAppStore((s) => s.settings.autoLockMinutes);

  useEffect(() => {
    if (lockStatus !== 'unlocked') return;

    const limit = autoLockMinutes * 60_000;
    const lock = () => useAppStore.getState().lock();
    let timer: number | undefined;
    let lastActive = 0;
    const arm = () => {
      lastActive = Date.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(lock, limit);
    };
    // Timers stand still while a phone sleeps, so on coming back go by the clock.
    const isOverdue = () => Date.now() - lastActive >= limit;
    const onReturn = () => {
      if (isOverdue()) lock();
    };
    const onActivity = () => {
      if (isOverdue()) lock();
      else arm();
    };

    arm();
    document.addEventListener('visibilitychange', onReturn);
    for (const evt of ACTIVITY_EVENTS) window.addEventListener(evt, onActivity);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onReturn);
      for (const evt of ACTIVITY_EVENTS) window.removeEventListener(evt, onActivity);
    };
  }, [lockStatus, autoLockMinutes]);
}
