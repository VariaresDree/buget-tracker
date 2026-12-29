import { useSyncExternalStore } from 'react';
import { CloudAlert, CloudCheck, CloudOff, RefreshCw } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** What sync is doing, for people who use it. Opens Settings, which says more. */
export default function SyncBadge() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  const usesSync = useAppStore((s) => s.syncEmail !== null || s.syncFailing);
  const status = useAppStore((s) => s.syncStatus);
  const failing = useAppStore((s) => s.syncFailing);
  // Version 0: signed in, but nothing has reached the server yet.
  const waiting = useAppStore((s) => s.syncVersion === 0 || s.dataEpoch !== s.lastSyncedEpoch);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  if (!usesSync) return null;

  const [Icon, label, tone] = !online
    ? ([CloudOff, 'Offline', ''] as const)
    : failing || status === 'passphrase' || status === 'error'
      ? ([CloudAlert, 'Sync problem', 'problem'] as const)
      : status === 'syncing' || waiting
        ? ([RefreshCw, 'Syncing', 'busy'] as const)
        : ([CloudCheck, 'Synced', ''] as const);

  return (
    <button
      type="button"
      className={`sync-badge ${tone}`}
      aria-label={`Sync status: ${label}`}
      onClick={() => setActiveTab('settings')}
    >
      <Icon size={16} aria-hidden="true" />
      <span>
        <span className="link-word">Treasury Link: </span>
        {label}
      </span>
    </button>
  );
}
