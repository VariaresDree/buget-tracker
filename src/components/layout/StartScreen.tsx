import { useEffect, useState } from 'react';

const SLOW_MS = 6000;

/** While saved data is being read. Looks like the one in index.html, which it takes over from. */
export default function StartScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="start" role="status">
      <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width={96} height={96} />
      <p>Opening your vault…</p>
      {slow && (
        <>
          <p>
            This is taking longer than usual. Another copy of this app, or a browser tab with it, may
            be holding on to your data. Close it and this will carry on by itself.
          </p>
          <button className="btn-primary" onClick={() => location.reload()}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}
