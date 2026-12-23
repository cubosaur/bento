// The Bento logo: the Swoosh tick. A tick drawn as one brush stroke in a curved line (one
// colour, 6 px, round ends), on a dark rounded square (#1f1f1f, corner 14 of 64). The same
// drawing is public/favicon.svg and the icon of the Windows app.

export const LOGO_COLOR = '#4cc38a';
/** The dark square of the logo. */
const BOX = '#1f1f1f';
const STROKE = 'M13 33c6 1 10 6 13 13 5-13 13-23 25-30';

/** boxed: on its dark square (as the app icon). Otherwise only the mark (as in the title bar). */
export function Logo({ size = 18, boxed = false }: { size?: number; boxed?: boolean }) {
  return (
    <svg className="logo" width={size} height={size} viewBox={boxed ? '0 0 64 64' : '6 6 52 52'} aria-hidden="true" style={{ color: LOGO_COLOR }}>
      {boxed && <rect width="64" height="64" rx="14" fill={BOX} />}
      <path d={STROKE} fill="none" stroke="currentColor" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
