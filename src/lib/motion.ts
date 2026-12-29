/** Where the device doesn't say it is fine to animate, don't. */
export const motionAllowed = () =>
  window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

const STARS = 16;
const BURST_MS = 1100; // a little longer than the CSS animation

/** A short burst of stars for good news. Decoration only: nothing depends on it. */
export function sparkle(): void {
  if (!motionAllowed()) return;
  const burst = document.createElement('div');
  burst.className = 'sparkles';
  burst.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < STARS; i++) {
    const star = document.createElement('i');
    const angle = (i / STARS) * 2 * Math.PI;
    const reach = 60 + ((i * 7) % 5) * 26; // uneven, so it doesn't read as a ring
    star.style.setProperty('--x', `${Math.round(Math.cos(angle) * reach)}px`);
    star.style.setProperty('--y', `${Math.round(Math.sin(angle) * reach)}px`);
    star.style.animationDelay = `${(i % 4) * 45}ms`;
    burst.append(star);
  }
  document.body.append(burst);
  window.setTimeout(() => burst.remove(), BURST_MS);
}
