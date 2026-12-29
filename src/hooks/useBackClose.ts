import { useEffect, useLayoutEffect, useRef } from 'react';

/** The form opens at its top; closing it puts the screen back where it was. */
function useKeepScroll(open: boolean): void {
  const place = useRef(0);
  const wasOpen = useRef(false);

  useLayoutEffect(() => {
    const page = document.documentElement;
    if (open) {
      wasOpen.current = true;
      page.scrollTop = 0;
      return;
    }
    if (wasOpen.current) page.scrollTop = place.current;
    wasOpen.current = false;
    // Tracked while scrolling: by the time `open` changes, the page has shrunk.
    const track = () => {
      place.current = page.scrollTop;
    };
    window.addEventListener('scroll', track, { passive: true });
    return () => window.removeEventListener('scroll', track);
  }, [open]);
}

/**
 * Make the phone's back button/gesture close an open form instead of leaving
 * the app. While `open`, one history entry stands for the form: Back pops it
 * and calls `onClose`; closing from the UI (Cancel/Save) pops it for us. An
 * `onClose` that returns false kept the form open. The screen under the form
 * keeps its scroll position.
 */
export function useBackClose(open: boolean, onClose: () => void | boolean): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Whether our entry is on the stack. A ref (not effect-local) so StrictMode's
  // double-invoked effect cannot push twice.
  const owned = useRef(false);
  useKeepScroll(open);

  useEffect(() => {
    if (!open) {
      if (owned.current) {
        owned.current = false;
        // Closed from the UI: drop our entry, unless a tab switch replaced it.
        if ((history.state as { overlay?: boolean } | null)?.overlay) history.back();
      }
      return;
    }
    const own = () => {
      owned.current = true;
      history.pushState({ ...(history.state as object | null), overlay: true }, '');
    };
    if (!owned.current) own();
    const onPop = () => {
      owned.current = false;
      if (onCloseRef.current() === false) own();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open]);
}
