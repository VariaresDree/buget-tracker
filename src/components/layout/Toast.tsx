import { useEffect } from 'react';
import { showError, useAppStore } from '../../store/useAppStore';

const VISIBLE_MS = 4000;
/** Long enough to notice a mistake and reach the button. */
const WITH_UNDO_MS = 8000;

const hide = () => useAppStore.setState({ toast: null, toastUndo: null });

/**
 * Brief confirmation that an action went through, with a way to take it back where there
 * is one. The live region is always in the DOM so screen readers announce the text when
 * it changes; it never takes focus.
 */
export default function Toast() {
  const toast = useAppStore((s) => s.toast);
  const undo = useAppStore((s) => s.toastUndo);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(hide, undo ? WITH_UNDO_MS : VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [toast, undo]);

  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div className="toast">
          {toast}
          {undo && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                hide();
                undo().catch(showError);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
