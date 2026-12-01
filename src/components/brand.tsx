export function Mark({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#3a2a1c" stroke="#e8a15a" strokeWidth="1.2" />
      <path d="M8 23.5h16" stroke="#f0c48a" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M10 21.5 16 8.5l6 13" stroke="#e8a15a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.2 17.2h7.6" stroke="#ffe1b5" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
