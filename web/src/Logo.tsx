// Sanduq mark (design AppIcon.dc.html, 1024 grid). Colours come from the --logo-* theme tokens, so it follows light/dark.
export function Logo({ size = 24, bg = true }: { size?: number; bg?: boolean }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      {bg && <>
        <defs>
          <linearGradient id="sq-logo-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--logo-top)" /><stop offset="1" stopColor="var(--logo-bottom)" /></linearGradient>
        </defs>
        <rect x="4" y="4" width="1016" height="1016" rx="228" fill="url(#sq-logo-bg)" stroke="var(--logo-edge)" strokeWidth="8" />
      </>}
      <path d="M164 470 V336 Q168 228 276 222 H748 Q856 228 860 336 V470 Z" fill="var(--logo-fg)" />
      <path d="M164 506 H860 V808 Q860 846 822 846 H202 Q164 846 164 808 Z" fill="var(--logo-fg)" />
      <g stroke="var(--logo-cut)" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M252 470 V352 Q254 274 306 228" strokeWidth="24" />
        <path d="M772 470 V352 Q770 274 718 228" strokeWidth="24" />
        <path d="M240 506 V732 Q240 782 290 782 H734 Q784 782 784 732 V506" strokeWidth="24" />
        <path d="M444 470 V408 A68 68 0 0 1 580 408 V470" strokeWidth="80" />
      </g>
      <path d="M444 470 V408 A68 68 0 0 1 580 408 V470" stroke="var(--logo-fg)" strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="396" y="462" width="232" height="236" rx="36" fill="var(--logo-cut)" />
      <rect x="420" y="486" width="184" height="188" rx="22" fill="var(--logo-fg)" />
      <circle cx="512" cy="562" r="26" fill="var(--logo-cut)" />
      <path d="M499 576 L490 628 H534 L525 576 Z" fill="var(--logo-cut)" />
    </svg>
  );
}
