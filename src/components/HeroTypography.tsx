export function HeroTypography() {
  return (
    <div
      aria-label="Hi, I'm Varshan"
      className="pointer-events-none absolute inset-x-0 top-[clamp(56px,8.2vh,92px)] z-0 select-none overflow-hidden px-[2.4%]"
    >
      <svg
        viewBox="0 0 1620 215"
        className="hero-svg-title mx-auto block h-auto w-full"
        role="img"
        aria-label="HI, I'M VARSHAN"
        preserveAspectRatio="xMidYMin meet"
      >
        <defs>
          <linearGradient id="silverTitleGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#9aa2af" />
            <stop offset="42%" stopColor="#c4ccd8" />
            <stop offset="82%" stopColor="#dfe6f0" />
            <stop offset="100%" stopColor="#ecf2fa" />
          </linearGradient>
        </defs>
        <text
          x="810"
          y="170"
          textAnchor="middle"
          fill="url(#silverTitleGrad)"
          fontFamily="Montserrat, Inter, sans-serif"
          fontWeight="900"
          fontSize="174"
          letterSpacing="-3"
        >
          HI, I&apos;M VARSHAN
        </text>
      </svg>
    </div>
  );
}
