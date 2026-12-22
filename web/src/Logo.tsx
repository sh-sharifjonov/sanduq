// Sanduq mark, design 3.1 (docs/design/3.1/src/components/Mark.dc.html, 1024 grid). Colours come from CSS classes (theme.css), never from style="" (CSP).
// Rounded tile: ink with a mint mark; mint with an ink mark in the dark theme.
const MARK =
  'M0 378H327.4C347.1 335.5 390.1 306 440 306H584C633.9 306 676.9 335.5 696.6 378H1024V434H708V610C708 678.5 652.5 734 584 734H440C371.5 734 316 678.5 316 610V434H0ZM590 456C590 412.9 555.1 378 512 378C468.9 378 434 412.9 434 456C434 484 448.8 508.6 471 522.4L455 626Q453.5 639.1 459.3 645.6Q465.1 652 478 652H546Q558.9 652 564.7 645.6Q570.5 639.1 569 626L553 522.4C575.2 508.6 590 484 590 456Z';

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <rect className="lg-tile" width="1024" height="1024" rx="232" />
      <path className="lg-mark" d={MARK} />
    </svg>
  );
}
