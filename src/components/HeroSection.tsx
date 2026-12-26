import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Navbar, type NavItem } from './Navbar';
import { HeroTypography } from './HeroTypography';
import { HeroIntro } from './HeroIntro';
import { ContactButton } from './ContactButton';
import { ParticlePortrait } from './ParticlePortrait';

gsap.registerPlugin(ScrollTrigger);

const SECTION_COPY: Record<NavItem, { title: string; subtitle: string; body: string }> = {
  ABOUT: {
    title: 'ABOUT VARSHAN',
    subtitle: 'Full Stack Developer & AI / ML Enthusiast',
    body: 'I engineer modern, high-performance web applications infused with practical machine learning — combining crisp frontend architecture, scalable backend systems, and interactive 3D graphics.',
  },
  SKILLS: {
    title: 'SKILLS & STACK',
    subtitle: 'Engineering Across Frontend, Backend & AI',
    body: 'React, TypeScript, Next.js, Node.js, Python, PyTorch, Three.js, WebGL/GLSL, Tailwind CSS, PostgreSQL, REST & GraphQL APIs, and scalable cloud deployments.',
  },
  RECOGNITION: {
    title: 'RECOGNITION',
    subtitle: 'Highlights & Achievements',
    body: 'Recognized for building innovative AI-powered web products, clean interactive engineering, and impactful real-world software solutions.',
  },
  PROJECTS: {
    title: 'SELECTED PROJECTS',
    subtitle: 'Built for Scale & Real-World Impact',
    body: 'Explore AI-driven web applications, intelligent automation pipelines, real-time collaborative tools, and WebGL creative engineering experiments.',
  },
  CONTACT: {
    title: 'GET IN TOUCH',
    subtitle: 'Available for Opportunities & Collaborations',
    body: 'Interested in working together on a scalable web application or AI product? Reach out directly and let’s build something remarkable.',
  },
};

export function HeroSection() {
  const heroRef = useRef<HTMLElement>(null);
  const pointerRef = useRef({
    nx: 0,
    ny: 0,
    active: 0,
    clicked: 0,
    clickNx: 0,
    clickNy: 0,
  });
  const scrollScatterRef = useRef(0);
  const moveTimeoutRef = useRef<number | null>(null);
  const [activePanel, setActivePanel] = useState<NavItem | null>(null);
  const [contactSent, setContactSent] = useState(false);

  // GSAP entrance & optional ScrollTrigger setup
  useEffect(() => {
    const ctx = gsap.context(() => {
      const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!prefersReduced) {
        gsap.from('.hero-svg-title', {
          opacity: 0,
          y: 24,
          duration: 1.05,
          ease: 'power3.out',
          delay: 0.1,
        });
        gsap.from('.hero-intro', {
          opacity: 0,
          x: -22,
          duration: 0.9,
          ease: 'power3.out',
          delay: 0.35,
        });
        gsap.from('.hero-cta-wrap', {
          opacity: 0,
          y: 18,
          duration: 0.85,
          ease: 'power3.out',
          delay: 0.45,
        });
        gsap.from('header nav ul li', {
          opacity: 0,
          y: -12,
          duration: 0.7,
          stagger: 0.06,
          ease: 'power2.out',
        });
      }

      // Wire GSAP ScrollTrigger gracefully for scroll-driven particle scatter
      ScrollTrigger.create({
        trigger: heroRef.current,
        start: 'top top',
        end: 'bottom top',
        scrub: 0.6,
        onUpdate: (self) => {
          scrollScatterRef.current = self.progress;
        },
      });
    }, heroRef);

    return () => ctx.revert();
  }, []);

  // Native window-level pointer tracking so zero child overlays or pointer-events CSS can block interaction
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const rect = heroRef.current?.getBoundingClientRect();
      if (!rect) return;
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!inside) {
        pointerRef.current.active = 0;
        return;
      }
      pointerRef.current.nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerRef.current.ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerRef.current.active = 1;

      if (moveTimeoutRef.current !== null) {
        window.clearTimeout(moveTimeoutRef.current);
      }
      // Smoothly settle back to exact original reference positions when cursor stops moving
      moveTimeoutRef.current = window.setTimeout(() => {
        pointerRef.current.active = 0;
      }, 380);
    };

    const onLeave = () => {
      if (moveTimeoutRef.current !== null) {
        window.clearTimeout(moveTimeoutRef.current);
      }
      pointerRef.current.active = 0;
    };

    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('a, button, input, textarea, [role="dialog"]')) return;
      const rect = heroRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }
      pointerRef.current.nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerRef.current.ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerRef.current.active = 1;
      pointerRef.current.clickNx = pointerRef.current.nx;
      pointerRef.current.clickNy = pointerRef.current.ny;
      pointerRef.current.clicked = performance.now();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerdown', onDown, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerdown', onDown);
      if (moveTimeoutRef.current !== null) {
        window.clearTimeout(moveTimeoutRef.current);
      }
    };
  }, []);

  const handleSelectNav = useCallback((item: NavItem) => {
    setContactSent(false);
    setActivePanel(item);
  }, []);

  // Close modal with Escape
  useEffect(() => {
    if (!activePanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePanel]);

  return (
    <section
      ref={heroRef}
      className="relative h-[100svh] min-h-[560px] w-full overflow-hidden bg-black"
    >
      {/* Top Navigation Bar */}
      <Navbar onSelect={handleSelectNav} />

      {/* Oversized Cool Silver-Gray Gradient Typography behind the portrait */}
      <HeroTypography />

      {/* Interactive GPU Silver Particle Portrait (Three.js + R3F + GLSL Ping-Pong FBO) */}
      <ParticlePortrait pointerRef={pointerRef} scrollScatterRef={scrollScatterRef} />

      {/* Foreground Hero UI: Left Introduction & Bottom-Right Contact Button */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[clamp(24px,6.2vh,64px)] z-20 flex flex-col items-start justify-between gap-6 px-[3.6%] sm:flex-row sm:items-end">
        <HeroIntro />
        <div className="hero-cta-wrap pointer-events-auto self-start sm:self-end sm:pb-2 sm:pr-[1.2%]">
          <ContactButton
            onClick={() => {
              setContactSent(false);
              setActivePanel('CONTACT');
            }}
          />
        </div>
      </div>

      {/* Clean Minimal Overlay Modal when clicking Nav items or Contact Me */}
      {activePanel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="panel-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActivePanel(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
        >
          <div className="relative w-full max-w-lg rounded-2xl border border-white/15 bg-[#08080c]/95 p-7 shadow-[0_0_60px_rgba(168,85,247,0.2)]">
            <button
              type="button"
              aria-label="Close dialog"
              onClick={() => setActivePanel(null)}
              className="absolute right-4 top-4 cursor-pointer rounded-full border border-white/15 px-2.5 py-1 text-xs uppercase tracking-widest text-white/70 transition hover:border-white/40 hover:text-white"
            >
              Esc
            </button>

            <p className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-fuchsia-400">
              {activePanel}
            </p>
            <h3
              id="panel-title"
              className="font-display mt-2 text-2xl font-extrabold uppercase tracking-wide text-white"
            >
              {SECTION_COPY[activePanel].title}
            </h3>
            <p className="mt-1 text-sm font-medium text-white/60">
              {SECTION_COPY[activePanel].subtitle}
            </p>
            <p className="mt-4 text-sm leading-relaxed text-white/80">
              {SECTION_COPY[activePanel].body}
            </p>

            {activePanel === 'CONTACT' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setContactSent(true);
                }}
                className="mt-6 flex flex-col gap-3"
              >
                {contactSent ? (
                  <p className="rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/10 px-4 py-3 text-sm text-fuchsia-200">
                    Thanks for reaching out! Your message has been queued.
                  </p>
                ) : (
                  <>
                    <input
                      type="text"
                      required
                      placeholder="Your name"
                      className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-fuchsia-400 focus:outline-none"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Your email"
                      className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-fuchsia-400 focus:outline-none"
                    />
                    <textarea
                      required
                      rows={3}
                      placeholder="Tell me about your project..."
                      className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-fuchsia-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="contact-btn mt-1 cursor-pointer self-end"
                    >
                      <span className="contact-btn-inner px-6 py-2.5">
                        <span className="font-display relative z-10 text-xs font-extrabold uppercase tracking-[0.08em] text-white">
                          SEND MESSAGE
                        </span>
                      </span>
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
