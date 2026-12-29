interface Props {
  /** Pixels, both ways. */
  size?: number;
  /** Eyes closed, as on the lock screen until someone starts typing. */
  asleep?: boolean;
}

const STAR = 'M0-10C1-3 3-1 10 0 3 1 1 3 0 10-1 3-3 1-10 0-3-1-1-3 0-10Z';

/** The vault keeper: a small star-crowned owl holding a coin. Decoration only. */
export default function VaultOwl({ size = 112, asleep = false }: Props) {
  return (
    <svg
      className={asleep ? 'owl asleep' : 'owl'}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="owl-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5566b8" />
          <stop offset="1" stopColor="#2c3675" />
        </linearGradient>
        <linearGradient id="owl-eye" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a1a6b" />
          <stop offset="0.55" stopColor="#6d55e8" />
          <stop offset="1" stopColor="#6fdcf7" />
        </linearGradient>
        <radialGradient id="owl-coin" cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#fff1c4" />
          <stop offset="0.6" stopColor="#ecc364" />
          <stop offset="1" stopColor="#b9812a" />
        </radialGradient>
      </defs>
      <ellipse className="owl-shadow" cx="60" cy="113" rx="27" ry="3.5" />
      {/* tail and wings behind the body */}
      <path d="M22 66c-9 10-9 26 0 36 8-3 13-10 14-20Z" fill="#232c63" />
      <path d="M98 66c9 10 9 26 0 36-8-3-13-10-14-20Z" fill="#232c63" />
      {/* ear tufts run into the head */}
      <path
        d="M28 14c8 1 15 5 19 10a40 40 0 0 1 26 0c4-5 11-9 19-10 1 9-1 16-4 21 6 9 9 20 9 32 0 25-15 43-37 43S23 92 23 67c0-12 3-23 9-32-3-5-5-12-4-21Z"
        fill="url(#owl-body)"
      />
      <path d="M31 18c5 2 9 5 12 9l-8 7c-3-5-4-10-4-16ZM89 18c-5 2-9 5-12 9l8 7c3-5 4-10 4-16Z" fill="#f2a9c4" opacity="0.75" />
      {/* belly, with a scatter of stars */}
      <path d="M60 66c17 0 26 9 26 22 0 12-11 20-26 20s-26-8-26-20c0-13 9-22 26-22Z" fill="#f7ecd2" />
      <g fill="#d9b25f" opacity="0.7">
        <path d={STAR} transform="translate(43 86) scale(.26)" />
        <path d={STAR} transform="translate(77 86) scale(.26)" />
        <path d={STAR} transform="translate(47 98) scale(.18)" />
        <path d={STAR} transform="translate(73 98) scale(.18)" />
      </g>
      {/* face */}
      <path d="M60 36c5-6 13-8 20-5 8 4 11 12 9 20-3 10-13 17-29 17S34 61 31 51c-2-8 1-16 9-20 7-3 15-1 20 5Z" fill="#fdf6e6" />
      <g className="owl-eyes">
        <ellipse cx="45" cy="50" rx="9" ry="10.5" fill="url(#owl-eye)" stroke="#1d1550" strokeWidth="1.6" />
        <ellipse cx="75" cy="50" rx="9" ry="10.5" fill="url(#owl-eye)" stroke="#1d1550" strokeWidth="1.6" />
        <g fill="#fff">
          <ellipse cx="41.8" cy="45.6" rx="3.1" ry="3.7" />
          <ellipse cx="71.8" cy="45.6" rx="3.1" ry="3.7" />
          <circle cx="48.6" cy="55" r="1.7" />
          <circle cx="78.6" cy="55" r="1.7" />
        </g>
      </g>
      <g className="owl-lids" fill="none" stroke="#1d1550" strokeWidth="2.4" strokeLinecap="round">
        <path d="M36.5 50.5c3 5 14 5 17 0" />
        <path d="M66.5 50.5c3 5 14 5 17 0" />
      </g>
      <g fill="#f79bb4" opacity="0.65">
        <ellipse cx="34.5" cy="60" rx="4" ry="2.2" />
        <ellipse cx="85.5" cy="60" rx="4" ry="2.2" />
      </g>
      <path d="M60 55l4 4.5-4 6-4-6Z" fill="#e9a93c" />
      {/* the star on its brow, and the coin it guards */}
      <path d={STAR} transform="translate(60 25) scale(.72)" fill="#f8dc93" />
      <circle cx="60" cy="96" r="12" fill="url(#owl-coin)" stroke="#a8742a" strokeWidth="1.2" />
      <circle cx="60" cy="96" r="9" fill="none" stroke="#a8742a" strokeWidth="0.7" opacity="0.7" />
      <path d={STAR} transform="translate(60 96) scale(.62)" fill="#a8742a" />
      <path d="M46 92c-3 1-4 5-2 8 2 2 5 2 6 0M74 92c3 1 4 5 2 8-2 2-5 2-6 0" fill="#3a4691" />
    </svg>
  );
}
