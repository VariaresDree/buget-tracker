const STAR = 'M0-10C.7-2.5 2.5-.7 10 0 2.5.7.7 2.5 0 10-.7 2.5-2.5.7-10 0-2.5-.7-.7-2.5 0-10Z';

/** Stars and the lines between them, as [x, y, size]. */
const CONSTELLATION = [
  [338, 34, 0.5], [382, 58, 0.36], [430, 40, 0.62], [470, 74, 0.4], [446, 108, 0.32], [398, 96, 0.46],
] as const;
const DUST = [
  [40, 30], [92, 62], [148, 24], [206, 70], [262, 26], [300, 84], [356, 118], [508, 26], [664, 22],
  [694, 96], [612, 128], [240, 116], [120, 104], [20, 88], [540, 112],
] as const;

/** Floating isles under a great moon (by day, a sun). Colours come from the theme. */
export default function TreasuryScene() {
  return (
    <svg
      className="scene"
      viewBox="0 0 720 240"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="var(--sky-1)" />
          <stop offset="0.6" stopColor="var(--sky-2)" />
          <stop offset="1" stopColor="var(--sky-3)" />
        </linearGradient>
        <radialGradient id="scene-orb" cx="0.36" cy="0.32" r="0.8">
          <stop offset="0" stopColor="var(--orb-1)" />
          <stop offset="1" stopColor="var(--orb-2)" />
        </radialGradient>
        <radialGradient id="scene-glow">
          <stop offset="0" stopColor="var(--orb-1)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--orb-1)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="720" height="240" fill="url(#scene-sky)" />

      <g fill="var(--scene-star)">
        {DUST.map(([x, y], i) => (
          <circle key={x} cx={x} cy={y} r={i % 3 === 0 ? 1.4 : 0.9} opacity={0.75} />
        ))}
      </g>
      <polyline
        points={CONSTELLATION.map(([x, y]) => `${x},${y}`).join(' ')}
        fill="none"
        stroke="var(--scene-star)"
        strokeWidth="0.8"
        opacity="0.45"
      />
      <g fill="var(--scene-star)" className="twinkle">
        {CONSTELLATION.map(([x, y, size]) => (
          <path key={x} d={STAR} transform={`translate(${x} ${y}) scale(${size})`} />
        ))}
      </g>
      <path d="M236 18 300 50" stroke="var(--scene-star)" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />

      {/* the moon or sun, inside an astrolabe */}
      <g className="orb">
        <circle cx="588" cy="86" r="118" fill="url(#scene-glow)" />
        <circle cx="588" cy="86" r="46" fill="url(#scene-orb)" />
        <g fill="none" stroke="var(--gold)" opacity="0.8">
          <circle cx="588" cy="86" r="62" strokeWidth="1" />
          <circle cx="588" cy="86" r="69" strokeWidth="5" strokeDasharray="1 8.03" opacity="0.7" />
          <ellipse cx="588" cy="86" rx="82" ry="26" strokeWidth="1" transform="rotate(-24 588 86)" />
        </g>
        <g fill="var(--gold)">
          <path d={STAR} transform="translate(588 24) scale(.7)" />
          <circle cx="663" cy="52.5" r="4" />
          <circle cx="513" cy="119" r="2.5" />
        </g>
      </g>

      {/* far peaks */}
      <path d="M150 240 226 168l26 20 52-58 40 42 30-22 62 62 40-34 46 40 56-54 48 44 32-24 62 56Z" fill="var(--peak-1)" />
      {/* floating isles, one with a little pavilion */}
      <g className="isle">
        <path d="M430 150h92c-6 14-18 18-26 32-5 8-10 20-18 28-6-10-9-18-16-26-10-10-26-16-32-34Z" fill="var(--peak-3)" />
        <path d="M426 150c10-8 24-10 50-10s42 2 50 10c-10 5-90 5-100 0Z" fill="var(--isle)" />
        <path d="M462 141v-16h28v16ZM455 126c8-3 16-9 21-17 5 8 13 14 21 17ZM474 110h4v-9h-4Z" fill="var(--gold)" />
        <path d="M473 141v-9a3 3 0 0 1 6 0v9Z" fill="var(--peak-3)" />
      </g>
      <g>
        <path d="M300 176h52c-4 8-10 10-15 18-3 5-6 11-10 16-4-6-6-10-10-14-6-6-14-10-17-20Z" fill="var(--peak-3)" />
        <path d="M297 176c7-5 15-6 29-6s22 1 29 6c-6 3-52 3-58 0Z" fill="var(--isle)" />
        <path d="M326 170c-6-6-8-14-4-24 9 5 12 14 8 24Z" fill="var(--gold)" opacity="0.85" />
      </g>
      {/* near peaks, then a sea of cloud */}
      <path d="M470 240 552 176l34 26 44-42 90 70v10Z" fill="var(--peak-2)" />
      <path
        d="M720 240H180c8-14 26-18 40-10 6-16 34-20 46-4 14-14 40-12 48 4 12-10 30-8 36 2 10-20 44-24 58-4 14-16 42-14 52 4 14-14 40-12 50 2 12-22 50-26 66-4 14-14 38-12 46 4 14-14 36-12 48 0 10-10 32-14 50-8Z"
        fill="var(--cloud)"
      />
    </svg>
  );
}
