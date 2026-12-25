import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';

/** Problems the user has to know about: a failed action, or data that didn't load. */
export default function ErrorNotice() {
  const error = useAppStore((s) => s.error);
  const loadFailed = useAppStore((s) => s.loadFailed);
  const unreadable = useAppStore((s) => s.unreadable);
  const [unreadableSeen, setUnreadableSeen] = useState(0);

  return (
    <>
      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error}</span>
          <button className="secondary" onClick={() => useAppStore.setState({ error: null })}>
            Dismiss
          </button>
        </div>
      )}
      {loadFailed && (
        <div className="notice notice-error" role="alert">
          <span>We couldn’t load your data from this device’s storage.</span>
          <button
            className="secondary"
            onClick={() => useAppStore.setState({ loadFailed: false })}
          >
            Try again
          </button>
        </div>
      )}
      {unreadable > unreadableSeen && (
        <div className="notice" role="status">
          <span>
            {unreadable === 1 ? '1 transaction can’t be read' : `${unreadable} transactions can’t be read`}
            , so the balances shown leave {unreadable === 1 ? 'it' : 'them'} out. Restoring a backup
            from Settings may bring {unreadable === 1 ? 'it' : 'them'} back.
          </span>
          <button className="secondary" onClick={() => setUnreadableSeen(unreadable)}>
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
