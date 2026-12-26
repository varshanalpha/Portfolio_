import { useState } from 'react';

export type NavItem = 'ABOUT' | 'SKILLS' | 'RECOGNITION' | 'PROJECTS' | 'CONTACT';

const NAV_ITEMS: NavItem[] = ['ABOUT', 'SKILLS', 'RECOGNITION', 'PROJECTS', 'CONTACT'];

interface NavbarProps {
  onSelect: (item: NavItem) => void;
}

export function Navbar({ onSelect }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleClick = (item: NavItem) => {
    setMenuOpen(false);
    onSelect(item);
  };

  return (
    <header className="relative z-30 w-full">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex w-full items-center justify-between px-[4.6%] pt-[clamp(18px,3vh,34px)]"
      >
        {/* Desktop Navigation — exact 5 evenly spaced items matching screenshot */}
        <ul className="hidden w-full items-center justify-between sm:flex">
          {NAV_ITEMS.map((item) => (
            <li key={item}>
              <a
                href={`#${item.toLowerCase()}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleClick(item);
                }}
                className="nav-link-item font-display inline-block text-[clamp(0.78rem,1.25vw,1.2rem)] font-bold uppercase tracking-[0.06em] text-white/95"
              >
                {item}
              </a>
            </li>
          ))}
        </ul>

        {/* Mobile Navigation */}
        <div className="flex w-full items-center justify-between sm:hidden">
          <span className="font-display text-sm font-extrabold uppercase tracking-[0.14em] text-white">
            VARSHAN
          </span>
          <button
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="flex h-10 w-10 flex-col items-end justify-center gap-1.5 rounded-full border border-white/20 bg-black/50 p-2.5 backdrop-blur-md"
          >
            <span
              className={`h-[1.5px] w-full bg-white transition-transform duration-300 ${
                menuOpen ? 'translate-y-[3.75px] rotate-45' : ''
              }`}
            />
            <span
              className={`h-[1.5px] w-4 bg-white transition-transform duration-300 ${
                menuOpen ? 'w-full -translate-y-[3.75px] -rotate-45' : ''
              }`}
            />
          </button>
        </div>
      </nav>

      {/* Mobile Dropdown Drawer */}
      {menuOpen && (
        <div className="fixed inset-x-4 top-[68px] z-40 rounded-2xl border border-white/15 bg-black/90 p-5 backdrop-blur-xl sm:hidden">
          <ul className="flex flex-col gap-4">
            {NAV_ITEMS.map((item) => (
              <li key={item}>
                <a
                  href={`#${item.toLowerCase()}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleClick(item);
                  }}
                  className="font-display block text-base font-bold uppercase tracking-[0.08em] text-white/90 transition hover:text-fuchsia-300"
                >
                  {item}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
