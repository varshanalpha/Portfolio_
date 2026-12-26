export function HeroIntro() {
  return (
    <div className="hero-intro pointer-events-none max-w-[clamp(240px,24.5vw,420px)]">
      <div className="flex items-stretch gap-3 sm:gap-3.5">
        <span
          aria-hidden="true"
          className="intro-accent-bar w-[2.5px] shrink-0 rounded-full sm:w-[3px]"
        />
        <h2 className="font-display text-[clamp(0.88rem,1.42vw,1.48rem)] font-extrabold uppercase leading-[1.24] tracking-[0.025em] text-white">
          <span className="block whitespace-nowrap">FULL STACK DEVELOPER</span>
          <span className="block whitespace-nowrap">
            &amp; <span className="text-[#c026d3] drop-shadow-[0_0_14px_rgba(192,38,211,0.45)]">AI / ML</span>{' '}
            ENTHUSIAST
          </span>
        </h2>
      </div>

      <p className="mt-4 text-[clamp(0.84rem,1.18vw,1.12rem)] font-normal leading-[1.58] tracking-[0.01em] text-white/88 sm:mt-5">
        Building scalable, AI-powered
        <br className="hidden sm:block" /> web applications that solve
        <br className="hidden sm:block" /> real-world problems.
      </p>
    </div>
  );
}
