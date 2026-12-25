import { useEffect, useRef } from 'react';

/** Asks for more rows as it nears the screen; also a button, for keyboards. */
export default function ShowOlder({ onShow }: { onShow: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);

  // No dependency list: watching afresh after each batch asks again if the
  // button is still close by.
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onShow();
      },
      { rootMargin: '1000px' },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  });

  return (
    <button type="button" className="secondary show-older" ref={ref} onClick={onShow}>
      Show older
    </button>
  );
}
