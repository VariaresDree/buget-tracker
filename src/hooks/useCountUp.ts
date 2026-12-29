import { useLayoutEffect, useRef, useState } from 'react';
import { motionAllowed } from '../lib/motion';

const COUNT_MS = 600;

/** Runs a number that changes to its new value. The first one shows at once. */
export function useCountUp(value: number | null): number | null {
  const [passing, setPassing] = useState<number | null>(null);
  const shown = useRef(value);

  useLayoutEffect(() => {
    const from = shown.current;
    if (from === null || value === null || from === value || !motionAllowed()) {
      shown.current = value;
      setPassing(null);
      return;
    }
    setPassing(from);
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const left = Math.max(0, 1 - (now - began) / COUNT_MS);
      shown.current = Math.round(value + (from - value) * left ** 3);
      setPassing(left === 0 ? null : shown.current);
      if (left > 0) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return passing ?? value;
}
