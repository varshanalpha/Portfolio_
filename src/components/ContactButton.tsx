interface ContactButtonProps {
  onClick: () => void;
}

export function ContactButton({ onClick }: ContactButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="contact-btn group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
    >
      <span className="contact-btn-inner px-[clamp(24px,2.8vw,46px)] py-[clamp(10px,1.25vw,16px)]">
        <span className="font-display relative z-10 text-[clamp(0.75rem,1.02vw,1rem)] font-extrabold uppercase tracking-[0.06em] text-white">
          CONTACT ME
        </span>
      </span>
    </button>
  );
}
