// Sanduq mark, variant A «Сундук-контур» (docs/design/2.0/AppIcon.dc.html, 1024 grid; same path as assets/brand/sanduq-icon-v2.svg).
// bg: emerald rounded tile with a white mark (app icon); without bg: gradient glyph for light surfaces.
const MARK =
  'M162 528C162 523.6 165.6 520 170 520H398.4C403.5 578.3 452.4 624 512 624C571.6 624 620.5 578.3 625.6 520H854C858.4 520 862 523.6 862 528V657C862 743.7 791.7 814 705 814H319C232.3 814 162 743.7 162 657ZM619.5 472C603.9 427.7 561.6 396 512 396C462.4 396 420.1 427.7 404.5 472H170C165.6 472 162 468.4 162 464V366C162 279.3 232.3 209 319 209H705C791.7 209 862 279.3 862 366V464C862 468.4 858.4 472 854 472ZM222 585V657C222 710 265 753 318 753H706C759 753 802 710 802 657V585C802 582.8 800.2 581 798 581H672C644.8 642.3 583.4 685 512 685C440.6 685 379.2 642.3 352 581H226C223.8 581 222 582.8 222 585ZM222 407C222 409.2 223.8 411 226 411H367.7C399.2 365.1 452.1 335 512 335C571.9 335 624.8 365.1 656.3 411H798C800.2 411 802 409.2 802 407V366C802 313 759 270 706 270H318C265 270 222 313 222 366ZM554 468C554 486.7 541.7 502.6 524.8 508L534 580Q534.5 586 531.7 589Q529 592 523 592H501Q495 592 492.3 589Q489.5 586 490 580L499.2 508C482.3 502.6 470 486.7 470 468C470 444.8 488.8 426 512 426C535.2 426 554 444.8 554 468Z';

export function Logo({ size = 24, bg = true }: { size?: number; bg?: boolean }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      {bg ? (
        <>
          <rect width="1024" height="1024" rx="228" fill="#059669" />
          <path d={MARK} fill="#ffffff" transform="translate(512 512) scale(0.92) translate(-512 -512)" />
        </>
      ) : (
        <>
          <defs>
            <linearGradient id="sq-logo-g" gradientUnits="userSpaceOnUse" x1="170" y1="860" x2="860" y2="170">
              <stop offset="0" stopColor="#0E6B45" /><stop offset="1" stopColor="#48C891" />
            </linearGradient>
          </defs>
          <path d={MARK} fill="url(#sq-logo-g)" transform="translate(512 512) scale(1.3) translate(-512 -512)" />
        </>
      )}
    </svg>
  );
}
